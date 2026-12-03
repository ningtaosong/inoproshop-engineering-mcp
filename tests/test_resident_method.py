# -*- coding: utf-8 -*-
import copy
import sys
import types
import unittest

import test_resident_core as fixtures
from test_resident_core import APP, OBJ, OTHER, c

MID='50000000-0000-4000-8000-000000000053'


class MethodCases(unittest.TestCase):
    def setUp(self):
        self.f=fixtures.Cases('test_many_separate_requests_same_handle')
        self.f.setUp()
        self.n=self.f.native
        self.call=self.f.call
        for oid in (OBJ,OTHER):
            row=self.n.state['nodes'][oid]
            row['declaration']='FUNCTION_BLOCK '+row['path'][-1]+'\r\nVAR\r\nEND_VAR'
        self.permissions=[]
        self.factories=0
        self.fault=None
        def permission(oid,creating=False):
            self.permissions.append((oid,creating))
            if self.fault=='permission' or (oid==MID and self.fault=='child-permission'):
                raise c.Rejection('native permission denied')
        def factory(parent,a):
            self.factories+=1
            parent_row=self.n.state['nodes'][parent]
            self.n.state['nodes'][MID]=dict(parent_row,objectId=MID,parentId=parent,path=parent_row['path']+[a['name']],
                nativeTypeId=c.METHOD,declaration='METHOD '+a['name']+(' : DINT' if a['returnType']=='DINT' else ''),implementation='')
            row=self.n.state['nodes'][MID]
            if self.fault=='throw':raise ValueError('factory threw after adding a node')
            if self.fault=='existing':return parent
            if self.fault=='parent':row['parentId']=OTHER
            if self.fault=='type':row['nativeTypeId']=c.POU
            if self.fault=='language':row['embeddedObjectTypes']=[]
            if self.fault=='header':row['declaration']='METHOD PRIVATE Bad'
            if self.fault=='other':self.n.state['nodes'][OTHER]['implementation']+='unexpected'
            return MID
        def declaration(oid,value):
            self.n.writes+=1
            self.n.state['nodes'][oid]['declaration']=value
            self.n.dirty=True
            if self.fault=='setter':raise IOError('setter failed after writing')
        def writable():
            if self.fault=='read-only':raise c.Rejection('read-only project file')
        self.n.method_file_writable=writable
        self.n.method_permission=permission
        self.n.create_method=factory
        self.n.replace_declaration=declaration

    def args(self,ret='DINT'):
        parent=self.call('read',dict(objectId=OBJ))['data']
        return dict(name='Run',parentId=OBJ,access='PUBLIC',returnType=ret,
            declaration=u'(* 中文 😀 *)\r\nMETHOD PUBLIC Run'+(' : DINT' if ret=='DINT' else '')+'\r\nVAR\r\nEND_VAR',
            implementation=u'// 原实现 😀\r\n'+('Run := 2;' if ret=='DINT' else ''),
            expectedParentHash=parent['contentHash'],expectedDiskHash=parent['diskHash'],
            expectedSnapshot=parent['snapshot'],expectedResidentVersion=parent['residentVersion'])

    def change_args(self,target):
        return dict(objectType='method',objectId=MID,parentId=OBJ,expectedHash=target['contentHash'],
            expectedResidentVersion=target['residentVersion'],declaration=target['declaration'],implementation=target['implementation'])

    def test_create_edit_read_and_noop(self):
        for ret in ('void','DINT'):
            self.setUp();a=self.args(ret);before=copy.deepcopy(self.n.state)
            result=self.call('create_method',a);self.assertEqual(result['status'],'succeeded',result)
            self.assertEqual(self.permissions,[(OBJ,True),(MID,False)])
            current=self.call('read',dict(objectId=MID))['data']
            self.assertEqual((current['declaration'],current['implementation'],current['parentPath'],current['methodReturnType']),
                             (a['declaration'],a['implementation'],before['nodes'][OBJ]['path'],ret))
            self.assertIn(MID,[x['objectId'] for x in self.call('list')['data']['objects']])
            self.assertEqual(self.call('read',dict(objectId=OBJ))['data']['contentHash'],a['expectedParentHash'])
            change=self.change_args(current);change['declaration']=change['declaration'].replace('END_VAR','    Test : DINT;\r\nEND_VAR')
            r=self.call('change',change);self.assertEqual(r['status'],'succeeded',r);self.assertEqual(r['data']['saveCalls'],1)
            change=self.change_args(r['data']);change['implementation']+=u'\r\n// 修改'
            r=self.call('change',change);self.assertEqual(r['status'],'succeeded',r);self.assertEqual(r['data']['implementation'],change['implementation'])
            noop=self.call('change',self.change_args(r['data']));self.assertEqual(noop['data']['noOp'],True);self.assertEqual(noop['data']['saveCalls'],0)
            self.assertEqual((self.factories,self.n.saves,self.n.writes),(1,3,4))
            observed=copy.deepcopy(self.n.state);del observed['nodes'][MID];self.assertEqual(observed,before)

    def test_same_name_other_parent_and_legacy_childless_writes(self):
        a=self.args()
        keep=self.n.state['nodes'][OTHER]
        sibling='50000000-0000-4000-8000-000000000054'
        self.n.state['nodes'][sibling]=dict(keep,objectId=sibling,parentId=OTHER,path=keep['path']+['Run'],nativeTypeId=c.METHOD,
                                             declaration='METHOD PUBLIC Run',implementation='')
        a=self.args();self.assertEqual(self.call('create_method',a)['status'],'succeeded')
        self.assertEqual(self.call('read',dict(objectId=sibling))['data']['parentId'],OTHER)
        self.assertEqual(self.call('read',dict(objectId=MID))['data']['parentId'],OBJ)
        parent=self.call('read',dict(objectId=OBJ))['data']
        for cmd in ('change','set_initializer'):
            args=dict(objectId=OBJ,expectedHash=parent['contentHash'],expectedResidentVersion=parent['residentVersion'],
                      declaration=parent['declaration'],implementation='// must not change')
            self.assertEqual(self.call(cmd,args)['status'],'conflict')
        self.assertEqual(self.call('create_method',self.args())['status'],'conflict')
        self.assertEqual((self.factories,self.n.saves),(1,1))

    def test_create_rejections_and_partial_results(self):
        for fault in ('permission','read-only','parent-hash','disk','snapshot','version','request-header','inherited','child-permission','existing','throw','parent','type','language','header','other','setter'):
            self.setUp();a=self.args();self.fault=fault
            for name,key in [('parent-hash','expectedParentHash'),('disk','expectedDiskHash'),('snapshot','expectedSnapshot'),('version','expectedResidentVersion')]:
                if name==fault:a[key]='0'*64
            if fault=='request-header':a['declaration']='METHOD Run : DINT'
            if fault=='inherited':self.n.state['nodes'][OBJ]['declaration']='FUNCTION_BLOCK Logic EXTENDS Base'
            r=self.call('create_method',a)
            post=fault in ('child-permission','existing','throw','parent','type','language','header','other','setter')
            self.assertEqual(r['status'],'unknown' if post else 'conflict',(fault,r))
            self.assertEqual(r['data']['firstError']['dispatched'],post)
            self.assertEqual(self.factories,int(post));self.assertEqual(self.n.saves,0)
            self.assertEqual(MID in self.n.state['nodes'],post)

    def test_edit_wrong_binding_and_partial_setter(self):
        self.assertEqual(self.call('create_method',self.args())['status'],'succeeded')
        a=self.change_args(self.call('read',dict(objectId=MID))['data'])
        for more in (dict(parentId=OTHER),dict(objectType=None),dict(expectedHash='0'*64),dict(expectedResidentVersion='0'*64),
                     dict(declaration='METHOD PUBLIC Renamed : DINT'),dict(declaration='METHOD PUBLIC Run'),
                     dict(declaration='METHOD PRIVATE Run : DINT')):
            r=self.call('change',dict(a,**more));self.assertEqual(r['status'],'conflict',r)
        self.n.fail_write=True
        a.update(declaration='METHOD PUBLIC Run : DINT',implementation='Run := 3;')
        r=self.call('change',a);self.assertEqual(r['status'],'unknown',r);self.assertEqual(self.n.saves,1)
        self.assertEqual(self.n.state['nodes'][MID]['declaration'],a['declaration'])
        self.assertIsNotNone(self.f.session.poison)

    def test_public_factory_arguments(self):
        calls=[]
        class Item(object):guid=MID
        class Parent(object):
            def create_method(self,*args):calls.append(args);return Item()
        module=types.ModuleType('scriptengine')
        class Languages(object):st=c.ST
        module.ImplementationLanguages=Languages;old=sys.modules.get('scriptengine');sys.modules['scriptengine']=module
        try:
            api=object.__new__(c.NativeProjectAdapter);api.objects={OBJ:Parent()};api._owned=lambda:None
            for ret in ('void','DINT'):
                self.assertEqual(api.create_method(OBJ,self.args(ret)),MID)
            self.assertEqual(calls,[('Run','',c.ST),('Run','DINT',c.ST)])
        finally:
            if old is None:del sys.modules['scriptengine']
            else:sys.modules['scriptengine']=old

if __name__=='__main__':unittest.main()
