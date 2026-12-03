# -*- coding: utf-8 -*-
import copy
import unittest
from test_resident_core import APP, OBJ, OTHER, c
import test_resident_core as fixtures

NEW='50000000-0000-4000-8000-000000000001'
METHOD='f8a58466-d7f6-439f-bbb8-d4600e41d099'

class PouCreateCases(unittest.TestCase):
    def setUp(self):
        fixture=fixtures.Cases('test_many_separate_requests_same_handle')
        fixture.setUp()
        self.native=fixture.native
        self.call=fixture.call
        self.read=fixture.read

    def prepare(self,kind='function',return_type='TIME',fault=None):
        name='NewItem'
        head=kind.upper()+' '+name
        if kind=='function':head+=' : '+return_type
        data=self.call('list')['data']
        args=dict(parentId=APP,pouType=kind,name=name,expectedSnapshot=data['snapshot'],
                  expectedResidentVersion=data['residentVersion'],declaration=u'(* 中文 😀 *)\r\n'+head+'\r\nVAR\r\nEND_VAR',
                  implementation=u'// 中文 😀\r\n')
        if kind=='function':args['returnType']=return_type
        self.factories=0
        def factory(aid,a):
            self.factories+=1
            row=dict(self.native.state['nodes'][OBJ],objectId=NEW,path=['Application',name],declaration=head,implementation='')
            self.native.state['nodes'][NEW]=row
            if fault=='throw':raise ValueError('Factory did not confirm its result')
            if fault=='existing':return OBJ
            if fault=='parent':row['parentId']=OTHER
            if fault=='name':row['path'][-1]='other'
            if fault=='kind':row['declaration']='PROGRAM '+name
            if fault=='return':row['declaration']='FUNCTION '+name+' : DINT'
            if fault=='language':row['embeddedObjectTypes']=[]
            if fault=='extra':self.native.state['nodes'][OTHER]['implementation']+='extra'
            return NEW
        def declaration(oid,value):
            self.native.writes+=1
            self.native.state['nodes'][oid]['declaration']=value
            if fault=='half':raise ValueError('Only declaration written')
        self.native.create_root_pou=factory
        self.native.replace_declaration=declaration
        return args

    def test_public_factory_arguments_and_returned_identity(self):
        import sys,types
        module=types.ModuleType('scriptengine')
        class Kinds(object):
            Program='native Program';FunctionBlock='native FB';Function='native Function'
        class Languages(object):st='native ST'
        module.PouType=Kinds;module.ImplementationLanguages=Languages
        previous=sys.modules.get('scriptengine')
        sys.modules['scriptengine']=module
        calls=[]
        class Item(object):guid=NEW
        class Parent(object):
            def create_pou(self,*args):
                calls.append(args)
                return Item()
        try:
            for kind,native in [('program',Kinds.Program),('function_block',Kinds.FunctionBlock),('function',Kinds.Function)]:
                a=dict(name='Sample',pouType=kind)
                if kind=='function':a['returnType']='DINT'
                # Exercise the shipped adapter using the vendor overload shapes in an isolated runtime.
                adapter=object.__new__(c.NativeProjectAdapter)
                adapter.objects={APP:Parent()}
                adapter._owned=lambda:None
                self.assertEqual(c.NativeProjectAdapter.create_root_pou(adapter,APP,a),NEW)
                expected=('Sample',native,Languages.st)
                self.assertEqual(calls[-1],expected+('DINT',) if kind=='function' else expected)
        finally:
            if previous is None:del sys.modules['scriptengine']
            else:sys.modules['scriptengine']=previous

    def test_create_and_read_all_supported_forms(self):
        for kind,rt in [('program',None),('function_block',None)]+[('function',t) for t in ['DINT','BOOL','INT','REAL','TIME']]:
            self.setUp()
            a=self.prepare(kind,rt)
            old=copy.deepcopy(self.native.state)
            reply=self.call('create_pou',a)
            self.assertEqual(reply['status'],'succeeded',reply)
            data=reply['data']
            self.assertEqual((data['objectId'],data['parentId'],data['pouType'],data.get('returnType')),(NEW,APP,kind,rt))
            self.assertEqual((self.factories,self.native.saves,self.native.writes),(1,1,2))
            self.assertTrue(data['saved']);self.assertFalse(data['reopened'])
            read=self.call('read',dict(objectId=NEW))['data']
            self.assertEqual((read['declaration'],read['implementation']),(a['declaration'],a['implementation']))
            final=copy.deepcopy(self.native.state);del final['nodes'][NEW]
            self.assertEqual(old,final)
            self.assertIn(NEW,[r['objectId'] for r in self.call('list')['data']['objects']])

    def test_visible_name_and_stale_request_reject_before_factory(self):
        for change in ['pool','nested','stale','parent','bad-header','wrong-return']:
            self.setUp()
            if change in ['pool','nested']:
                r=self.native.state['nodes'][OTHER];r['path'][-1]='nEWiTEM'
                if change=='pool':r['applicationId']=None
                else:r['parentId']=OBJ
            a=self.prepare()
            if change=='stale':a['expectedSnapshot']='0'*64
            if change=='parent':a['parentId']=OTHER
            if change=='bad-header':a['declaration']='PROGRAM Wrong'
            if change=='wrong-return':a['returnType']='DINT'
            result=self.call('create_pou',a)
            self.assertEqual(result['status'],'conflict',result)
            self.assertTrue(result['data']['recoverableRejection'])
            self.assertEqual((self.factories,self.native.saves,self.native.writes),(0,0,0))

    def test_method_proxy_and_other_application_are_outside_collision_scope(self):
        for proxy in [False,True]:
            self.setUp();n=self.native.state['nodes'][OTHER];n['path'][-1]='NewItem'
            if proxy:n['nativeTypeId']=METHOD
            else:n['applicationId']=OTHER
            a=self.prepare()
            result=self.call('create_pou',a);self.assertEqual(result['status'],'succeeded',result)

    def test_factory_or_partial_write_failure_freezes_without_save(self):
        for fault in ['throw','existing','parent','name','kind','return','language','extra','half']:
            self.setUp();a=self.prepare(fault=fault)
            result=self.call('create_pou',a)
            self.assertEqual(result['status'],'unknown',result)
            self.assertTrue(result['data']['firstError']['dispatched'])
            self.assertFalse(result['data']['recoverableRejection'])
            self.assertEqual((self.factories,self.native.saves,self.native.writes),(1,0,1 if fault=='half' else 0))
            self.assertIn(NEW,self.native.state['nodes'])
            self.assertRaises(c.Conflict,self.read)

if __name__=='__main__':unittest.main()
