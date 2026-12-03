# -*- coding: utf-8 -*-
import copy
import sys
import types
import unittest
import test_resident_core as fixtures
from test_resident_core import c, APP, OBJ, OTHER

NEW='50000000-0000-4000-8000-000000000001'
GVL='ffbfa93a-b94d-45fc-a329-229860183b1d'
DEFAULTS={'gvl':'VAR_GLOBAL\nEND_VAR','structure':'TYPE Sample : STRUCT\nEND_STRUCT END_TYPE',
          'enum':"{attribute 'qualified_only'} {attribute 'strict'} TYPE Sample : (enum_member := 0); END_TYPE",
          'array':'TYPE Sample : ARRAY [2..5] OF DINT; END_TYPE'}
DECLARATIONS={'gvl':'VAR_GLOBAL\n Count : DINT;\nEND_VAR','structure':'TYPE Sample : STRUCT\n Value : REAL;\nEND_STRUCT END_TYPE',
              'enum':'TYPE Sample : (Idle := -1, Running := 3); END_TYPE','array':DEFAULTS['array']}

class DeclarationCreateCases(unittest.TestCase):
    def setUp(self):
        f=fixtures.Cases('test_many_separate_requests_same_handle');f.setUp()
        self.native=f.native;self.call=f.call;self.factories=0

    def prepare(self,kind,fault=None):
        def factory(aid,args):
            self.factories+=1
            row=dict(self.native.state['nodes'][OBJ],objectId=NEW,path=['Application','Sample'],
                     declaration=DEFAULTS[kind],nativeTypeId=GVL if kind=='gvl' else c.STRUCT,
                     implementation=None,embeddedObjectTypes=[])
            self.native.state['nodes'][NEW]=row
            if fault=='throw':raise ValueError('Factory threw after adding node')
            if fault=='old-guid':return OBJ
            if fault=='wrong-kind':row['declaration']=DEFAULTS['enum']
            if fault=='wrong-parent':row['parentId']=OTHER
            if fault=='wrong-bounds':row['declaration']=DEFAULTS['array'].replace('2..5','0..5')
            if fault=='other-node':self.native.state['nodes'][OTHER]['implementation']+='extra'
            if fault=='unexpected-implementation':row['implementation']=''
            return NEW
        def replace(oid,text):
            self.native.writes+=1;self.native.state['nodes'][oid]['declaration']=text
            if fault=='setter':raise ValueError('Declaration setter threw')
        self.native.create_root_declaration=factory
        self.native.replace_declaration=replace
        version=self.call('list')['data']
        return dict(name='Sample',parentId=APP,objectType=kind,expectedSnapshot=version['snapshot'],
                    expectedResidentVersion=version['residentVersion'],declaration=u'(* 中文 😀 *)\r\n'+DECLARATIONS[kind].replace('\n','\r\n'))

    def test_four_creation_kinds(self):
        for kind in ('gvl','structure','enum','array'):
            self.setUp();a=self.prepare(kind);before=copy.deepcopy(self.native.state)
            r=self.call('create_declaration',a);self.assertEqual(r['status'],'succeeded',r)
            obj=self.call('read',dict(objectId=NEW))['data']
            self.assertEqual((obj['objectType'],obj['declaration'],obj['hasImplementation'],obj['implementation']),(kind,a['declaration'],False,''))
            self.assertEqual((self.factories,self.native.writes,self.native.saves),(1,1,1))
            self.assertIn(NEW,[row['objectId'] for row in self.call('list')['data']['objects']])
            after=copy.deepcopy(self.native.state);node=after['nodes'].pop(NEW);self.assertIsNone(node['implementation']);self.assertEqual(before,after)

    def test_dispatched_failures_do_not_save_or_remove_object(self):
        for fault in ('throw','old-guid','wrong-kind','wrong-parent','wrong-bounds','other-node','unexpected-implementation','setter'):
            self.setUp();r=self.call('create_declaration',self.prepare('array',fault))
            self.assertEqual(r['status'],'unknown',r);self.assertTrue(r['data']['firstError']['dispatched'])
            self.assertEqual((self.factories,self.native.saves),(1,0));self.assertIn(NEW,self.native.state['nodes'])

    def test_reject_before_factory(self):
        for fault in ('duplicate','invalid-enum','stale','wrong-parent'):
            self.setUp()
            if fault=='duplicate':self.native.state['nodes'][OTHER]['path'][-1]='sample'
            a=self.prepare('enum')
            if fault=='invalid-enum':a['declaration']=DEFAULTS['enum']
            if fault=='stale':a['expectedSnapshot']='0'*64
            if fault=='wrong-parent':a['parentId']=OTHER
            r=self.call('create_declaration',a);self.assertEqual(r['status'],'conflict',r)
            self.assertTrue(r['data']['recoverableRejection']);self.assertEqual((self.factories,self.native.saves,self.native.writes),(0,0,0))

    def test_public_factory_calls(self):
        calls=[]
        class Item(object):guid=NEW
        class Parent(object):
            def create_gvl(self,*args):calls.append(args);return Item()
            def create_dut(self,*args):calls.append(args);return Item()
        class Kinds(object):Structure='structure';Enumeration='enum';Alias='alias'
        module=types.ModuleType('scriptengine');module.DutType=Kinds;old=sys.modules.get('scriptengine');sys.modules['scriptengine']=module
        try:
            api=object.__new__(c.NativeProjectAdapter);api.objects={APP:Parent()};api._owned=lambda:None
            for kind,expected in [('gvl',('Sample',)),('structure',('Sample',Kinds.Structure,'')),('enum',('Sample',Kinds.Enumeration,'')),('array',('Sample',Kinds.Alias,'ARRAY [2..5] OF DINT'))]:
                a=self.prepare(kind);self.assertEqual(c.NativeProjectAdapter.create_root_declaration(api,APP,a),NEW);self.assertEqual(calls[-1],expected)
        finally:
            if old is None:del sys.modules['scriptengine']
            else:sys.modules['scriptengine']=old

if __name__=='__main__':unittest.main()
