# -*- coding: utf-8 -*-
"""Native Property/accessor lifecycle with the real resident core and a substitute factory."""
import copy
import sys
import types
import unittest

import test_resident_method as methods
from test_resident_core import APP, OBJ, OTHER, c

PROP='50000000-0000-4000-8000-000000000054'
GET='50000000-0000-4000-8000-000000000055'
SET='50000000-0000-4000-8000-000000000053'

class PropertyCases(unittest.TestCase):
    def setUp(self):
        self.base=methods.MethodCases('test_create_edit_read_and_noop')
        self.base.setUp()
        self.n=self.base.n
        self.call=self.base.call
        self.fault=None
        self.removed=[]
        self.factories=0
        self.n.create_property=self.factory
        self.n.remove_factory_set=self.remove

    def factory(self,parent,a):
        self.factories+=1
        nodes=self.n.state['nodes'];fb=nodes[parent];p=dict(fb,objectId=PROP,parentId=parent,path=fb['path']+[a['name']],
            nativeTypeId=c.PROPERTY,embeddedObjectTypes=[],declaration='PROPERTY '+a['name']+' : DINT',implementation=None)
        nodes[PROP]=p
        for oid,role in [(GET,'Get'),(SET,'Set')]:
            if role=='Set' and self.fault=='get-only':continue
            nodes[oid]=dict(fb,objectId=oid,parentId=PROP,path=p['path']+[role],nativeTypeId=c.ACCESSOR,declaration='VAR\r\nEND_VAR\r\n',implementation='')
        if self.fault=='throw':raise ValueError('Factory changed state then threw')
        if self.fault=='existing':return parent
        if self.fault=='parent':p['parentId']=OTHER
        if self.fault=='wrong-get':nodes[GET]['nativeTypeId']=c.METHOD
        if self.fault=='extra-accessor':
            extra='90000000-0000-4000-8000-000000000001'
            nodes[extra]=dict(nodes[SET],objectId=extra)
        if self.fault=='set-text':nodes[SET]['implementation']='// user'
        if self.fault=='set-language':nodes[SET]['embeddedObjectTypes']=[]
        if self.fault=='extra':nodes[OTHER]['declaration']+='// unrelated'
        if self.fault=='race':
            def race(n):
                if 'factory.json' in self.base.f.records:n.state['nodes'][SET]['implementation']='// changed'
            self.n.hook=race
        return PROP

    def remove(self,oid):
        self.removed.append(oid)
        if self.fault=='remove-failed':raise ValueError('remove failed')
        if self.fault!='not-removed':del self.n.state['nodes'][oid]

    def args(self):
        parent=self.call('read',dict(objectId=OBJ))['data']
        return dict(name='Count',parentId=OBJ,access='PUBLIC',propertyType='DINT',
            declaration=u'(* 中文 😀 *)\r\nPROPERTY PUBLIC Count : DINT',getDeclaration='VAR\r\nEND_VAR',
            getImplementation=u'// 读回 😀\r\nCount := 1;',expectedParentHash=parent['contentHash'],
            expectedSnapshot=parent['snapshot'],expectedDiskHash=parent['diskHash'],expectedResidentVersion=parent['residentVersion'])

    def edit(self,target=GET,**overrides):
        obj=self.call('read',dict(objectId=target))['data']
        a=dict(objectType=obj['objectType'],objectId=target,parentId=PROP,fbId=OBJ,expectedHash=obj['contentHash'],
            expectedResidentVersion=obj['residentVersion'],expectedPropertyHash=obj['propertyContentHash'],
            expectedAccessorVersion=obj['accessorVersion'],expectedSnapshot=obj['snapshot'],expectedDiskHash=obj['diskHash'],
            declaration=obj['declaration'],implementation=obj['implementation'])
        a.update(overrides);return self.call('change',a)

    def test_create_read_edit_and_noop(self):
        for fault in (None,'get-only'):
            self.setUp();self.fault=fault;a=self.args();original=copy.deepcopy(self.n.state['nodes'])
            result=self.call('create_property',a);self.assertEqual(result['status'],'succeeded',result)
            self.assertEqual(self.removed,[] if fault else [SET]);self.assertEqual(result['data']['saveCalls'],1)
            self.assertEqual(result['data']['getter']['objectId'],GET)
            listing=self.call('list')['data']['objects'];self.assertEqual(set(r['objectId'] for r in listing),set([OBJ,OTHER,PROP,GET]))
            self.assertEqual(self.call('read',dict(objectId=PROP))['data']['implementation'],'')
            self.assertEqual(self.edit()['data']['saveCalls'],0)
            d=u'VAR\r\n    local : DINT; // 中文 😀\r\nEND_VAR'
            changed=self.edit(declaration=d,implementation='Count := 2;')
            self.assertEqual(changed['status'],'succeeded',changed)
            self.assertEqual((self.n.saves,self.call('read',dict(objectId=GET))['data']['declaration']),(2,d))
            for oid,row in original.items():self.assertEqual(self.n.state['nodes'][oid],row)

    def test_wrong_versions_and_existing_children(self):
        for patch in (dict(expectedParentHash='a'*64),dict(expectedDiskHash='f'*64),dict(propertyMode='read-write'),dict(access='PRIVATE')):
            self.setUp();a=self.args();a.update(patch);r=self.call('create_property',a)
            self.assertEqual((r['status'],self.factories,self.n.saves),('conflict',0,0))
        self.setUp();self.assertEqual(self.call('create_property',self.args())['status'],'succeeded')
        self.assertEqual(self.call('create_property',self.args())['status'],'conflict')
        for patch in (dict(fbId=OTHER),dict(parentId=OTHER),dict(expectedPropertyHash='f'*64),dict(expectedAccessorVersion='f'*64),dict(expectedDiskHash='f'*64),dict(expectedSnapshot='f'*64)):
            self.assertEqual(self.edit(**patch)['status'],'conflict')
        self.assertEqual((self.factories,self.n.saves),(1,1))
        # An existing Set must never be removed or treated as a read-only Get.
        n=self.n.state['nodes'];n[SET]=dict(n[GET],objectId=SET,path=n[PROP]['path']+['Set'])
        self.assertFalse(self.call('read',dict(objectId=GET))['data']['readOnly'])
        self.assertEqual(self.call('read',dict(objectId=SET))['data']['objectType'],'property_set')
        self.assertEqual(self.removed,[SET])

    def writable(self):
        a=self.args();a.update(propertyMode='read-write',setDeclaration='VAR\r\nEND_VAR',setImplementation='x := Count;')
        return a

    def test_writable_create_and_edit_each_side(self):
        a=self.writable();r=self.call('create_property',a)
        self.assertEqual(r['status'],'succeeded',r)
        self.assertEqual((r['data']['getter']['objectId'],r['data']['setter']['objectId']),(GET,SET))
        self.assertEqual(self.removed,[])
        self.assertNotIn('accessor-cleanup.json',self.base.f.records)
        self.assertNotIn('accessor-removal-intent.json',self.base.f.records)
        for target,other,text in [(SET,GET,u'x := Count + 1; // 中文😀'),(GET,SET,'Count := x;')]:
            original=copy.deepcopy(self.n.state['nodes'])
            changed=self.edit(target,implementation=text)
            self.assertEqual(changed['status'],'succeeded',changed)
            original[target]['implementation']=text
            self.assertEqual(self.n.state['nodes'],original)
            self.assertEqual(self.call('read',dict(objectId=target))['data']['implementation'],text)
            self.assertEqual(self.edit(target)['data']['saveCalls'],0)
            wrong=self.edit(target,objectId=other)
            self.assertEqual(wrong['status'],'conflict')
            for key in ('expectedPropertyHash','expectedAccessorVersion','expectedSnapshot'):
                self.assertEqual(self.edit(target,**{key:'f'*64})['status'],'conflict')
        self.assertEqual((self.factories,self.n.saves),(1,3))

    def test_writable_factory_and_permission_failures(self):
        for fault in ('get-only','extra-accessor','set-text','set-language','wrong-get','race'):
            self.setUp();a=self.writable();self.fault=fault
            result=self.call('create_property',a)
            self.assertEqual((result['status'],self.factories,self.removed,self.n.saves),('unknown',1,[],0),fault)
        for denied in (OBJ,GET,SET):
            self.setUp();a=self.writable()
            def permission(oid,creating=False):
                if oid==denied:raise c.Rejection('Permission denied')
            self.n.method_permission=permission
            result=self.call('create_property',a)
            self.assertEqual(result['status'],'conflict' if denied==OBJ else 'unknown',denied)
            self.assertEqual((self.n.saves,self.removed),(0,[]))
        self.setUp();a=self.writable();self.n.fail_write=True
        result=self.call('create_property',a)
        self.assertEqual((result['status'],self.n.saves,self.removed),('unknown',0,[]))

    def test_same_name_different_fb_does_not_identify_get(self):
        self.assertEqual(self.call('create_property',self.args())['status'],'succeeded')
        nodes=self.n.state['nodes'];other_prop='60000000-0000-4000-8000-000000000054';other_get='60000000-0000-4000-8000-000000000055'
        nodes[other_prop]=dict(nodes[PROP],objectId=other_prop,parentId=OTHER,path=nodes[OTHER]['path']+['Count'])
        nodes[other_get]=dict(nodes[GET],objectId=other_get,parentId=other_prop,path=nodes[other_prop]['path']+['Get'])
        original=copy.deepcopy(nodes[other_get])
        self.assertEqual(self.call('read',dict(objectId=other_get))['data']['fbId'],OTHER)
        r=self.edit(parentId=other_prop,fbId=OTHER,implementation='Count := 10;')
        self.assertEqual(r['status'],'conflict');self.assertFalse(r['data']['firstError']['dispatched'])
        self.assertEqual(nodes[other_get],original);self.assertEqual(self.n.saves,1)
        parent=self.call('read',dict(objectId=OBJ))['data']
        r=self.call('change',dict(objectId=OBJ,expectedHash=parent['contentHash'],expectedResidentVersion=parent['residentVersion'],
            declaration=parent['declaration'],implementation='// no'))
        self.assertEqual(r['status'],'conflict');self.assertEqual(self.n.saves,1)

    def test_partial_factory_and_default_set(self):
        for fault in ('throw','existing','parent','wrong-get','set-text','set-language','extra','race','remove-failed','not-removed'):
            self.setUp();self.fault=fault;r=self.call('create_property',self.args())
            self.assertEqual((r['status'],self.factories,self.n.saves),('unknown',1,0),fault)
            self.assertEqual(self.removed,[SET] if fault in ('remove-failed','not-removed') else [],fault)
            self.assertIn(PROP,self.n.state['nodes'])
        self.setUp();self.n.fail_write=True;r=self.call('create_property',self.args())
        self.assertEqual((r['status'],self.n.saves),('unknown',0))

    def test_public_factory_arguments(self):
        calls=[]
        class Item(object):
            guid=PROP
            def create_property(self,*args):calls.append(args);return self
            def remove(self):calls.append('remove')
        module=types.ModuleType('scriptengine');module.ImplementationLanguages=type('Languages',(object,),{'st':c.ST})
        old=sys.modules.get('scriptengine');sys.modules['scriptengine']=module
        try:
            api=c.NativeProjectAdapter.__new__(c.NativeProjectAdapter);api._owned=lambda:None;api.objects={OBJ:Item(),SET:Item()}
            self.assertEqual(api.create_property(OBJ,self.args()),PROP);api.remove_factory_set(SET)
            self.assertEqual(calls,[('Count','DINT',c.ST),'remove'])
        finally:
            if old is None:del sys.modules['scriptengine']
            else:sys.modules['scriptengine']=old
