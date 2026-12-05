# -*- coding: utf-8 -*-
import copy
import unittest
import test_resident_task_create as create
from test_resident_core import APP, OBJ, OTHER, c

LEAVES=['41000000-0000-4000-8000-00000000000'+str(i) for i in range(6)]
REMARK=u'第二条：保留此备注'

class TaskReplaceCases(unittest.TestCase):
    def setUp(self):
        self.fixture=create.TaskCreateCases('test_factory_defaults_ordered_calls_and_single_save')
        self.fixture.setUp()
        self.f=self.fixture.f
        self.task=self.fixture.base.task
        self.task['calls']=[['First','None'],['Keep',REMARK],['Last','']]
        self.nodes=self.fixture.nodes
        for oid,row in zip(LEAVES,self.task['calls']):
            self.nodes[oid]=c.task_call_node(self.task,row[0],oid)
        self.f.native.node_order=list(self.nodes)
        self.dispatches=[]
        self.fault=None
        self.f.native.replace_task_call=self.replace
        factory_context=self.f.native.task_factory_context
        def context(s,a):
            result=dict(factory_context(s,a),ideVersion='1.9.1.6')
            if self.dispatches and self.fault=='controller':result['controller']['version']='different'
            if self.f.native.saves and self.fault=='saved-ide':result['ideVersion']='1.9.1.5'
            return result
        self.f.native.task_factory_context=context
        saved=self.f.native.saved_snapshot
        def saved_snapshot():
            read=saved()
            if self.fault=='saved-guid':
                nodes=read['state']['nodes']
                nodes[LEAVES[3]]=dict(nodes.pop(LEAVES[1]),objectId=LEAVES[3])
            return read
        self.f.native.saved_snapshot=saved_snapshot

    def replace(self,task_id,index,name,comment):
        self.dispatches.append((task_id,index,name,comment))
        self.task['calls'][index]=[name,comment]
        if self.fault=='partial':raise ValueError('native replace changed name then failed')
        selected=LEAVES[index]
        new_id=LEAVES[3] if self.fault in ('new-target-leaf','all-fresh') else selected
        del self.nodes[selected]
        self.nodes[new_id]=c.task_call_node(self.task,name,new_id)
        if self.fault=='wrong-parent':self.nodes[new_id]['parentId']=APP
        if self.fault=='all-fresh':
            for i,new in [(0,LEAVES[4]),(2,LEAVES[5])]:
                self.nodes[new]=dict(self.nodes.pop(LEAVES[i]),objectId=new)
        if self.fault=='crossed-ids':
            a,b=LEAVES[0],LEAVES[2]
            self.nodes[a],self.nodes[b]=dict(self.nodes[b],objectId=a),dict(self.nodes[a],objectId=b)
        if self.fault=='neighbor-source':self.nodes[LEAVES[0]]['implementation']='unexpected'
        if self.fault=='comment':self.task['calls'][index][1]=''
        if self.fault=='order':self.task['calls'].reverse()
        if self.fault=='old-program':self.nodes[OTHER]['implementation']+='changed'
        if self.fault=='watchdog':self.task['watchdog']['enabled']['value']=True
        self.f.native.node_order=list(self.nodes)

    def request(self,**patch):
        current=self.fixture.base.inspect()
        def source(oid):return self.f.call('read',dict(objectId=oid))['data']['contentHash']
        a=dict(projectId=create.fixture.PROJECT,taskConfigurationId=create.CFG,taskId=self.task['objectId'],
               oldProgramId=OTHER,expectedOldProgramHash=source(OTHER),programId=OBJ,expectedProgramHash=source(OBJ),
               expectedCallOrder=1,expectedCall=['Keep',REMARK],expectedDiskHash=self.f.disk,
               expectedResidentVersion=current['residentVersion'],expectedTaskVersion=current['configurationVersion'])
        a.update(patch)
        return self.f.call('task_call_replace',a)

    def test_single_native_replacement_preserves_neighbors_and_source(self):
        for fault in (None,'new-target-leaf','all-fresh'):
            self.setUp();self.fault=fault
            original=copy.deepcopy(self.f.native.state)
            result=self.request();self.assertEqual(result['status'],'succeeded',result)
            data=result['data']
            self.assertEqual(data['replacedCall'],dict(order=1,previousRaw=['Keep',REMARK],raw=['Logic',REMARK],oldProgramId=OTHER,programId=OBJ))
            self.assertEqual(data['oldProgram']['objectId'],OTHER);self.assertEqual(data['program']['objectId'],OBJ)
            self.assertEqual(self.dispatches,[(self.task['objectId'],1,'Logic',REMARK)])
            self.assertEqual(data['afterReplace'],data['after']);self.assertEqual(data['reopened'],False)
            self.assertEqual((data['saveCalls'],self.f.native.saves),(1,1))
            original['nodes'][self.task['objectId']]['calls'][1]=['Logic',REMARK]
            del original['nodes'][LEAVES[1]]
            oid=LEAVES[3] if fault else LEAVES[1]
            original['nodes'][oid]=c.task_call_node(self.task,'Logic',oid)
            if fault=='all-fresh':
                for i,new in [(0,LEAVES[4]),(2,LEAVES[5])]:
                    original['nodes'][new]=dict(original['nodes'].pop(LEAVES[i]),objectId=new)
            self.assertEqual(self.f.native.state,original)

    def test_exact_original_row_definitions_and_current_version_required(self):
        for patch in [dict(expectedCallOrder=0),dict(expectedCallOrder=3),dict(expectedCall=['Keep','']),
                      dict(expectedOldProgramHash='0'*64),dict(expectedProgramHash='0'*64),
                      dict(expectedDiskHash='0'*64),dict(expectedTaskVersion='0'*64),
                      dict(programId=OTHER,expectedProgramHash=self.f.call('read',dict(objectId=OTHER))['data']['contentHash'])]:
            self.assertEqual(self.request(**patch)['status'],'conflict',patch)
        for label in ('App.Keep','App.Logic','invalid[0]'):
            self.task['calls'][0][0]=label
            self.nodes[LEAVES[0]]['path'][-1]=label
            self.assertEqual(self.request()['status'],'conflict',label)
        self.assertEqual((len(self.dispatches),self.f.native.saves),(0,0))

    def test_partial_call_or_unrelated_changes_freeze_and_missing_receipt_keeps_real_count(self):
        for fault in ('partial','wrong-parent','crossed-ids','neighbor-source','comment','order','old-program','watchdog','controller',
                      'saved-ide','saved-guid','save-receipt.json'):
            self.setUp();self.fault=fault
            if fault=='save-receipt.json':self.f.failure=fault
            result=self.request();self.assertEqual(result['status'],'unknown',(fault,result))
            self.assertEqual(len(self.dispatches),1)
            self.assertEqual(self.f.native.saves,int(fault in ('saved-ide','saved-guid','save-receipt.json')))
            self.assertRaises(c.Conflict,self.fixture.base.inspect)

    def test_existing_native_collection_replace_and_ide_version_gate(self):
        adapter=c.NativeProjectAdapter(None,'offline.project',None,None)
        class Collection(list):
            def replace(self,index,name,comment):self[index]=(name,comment)
        cfg=create.Item(guid=create.CFG,is_task_configuration=True)
        calls=Collection([('Keep',REMARK)])
        task=create.Item(is_task=True,parent=cfg,pous=calls)
        device=create.Item(is_device=True,get_device_identification=lambda:create.Item(type=4102,id='10f4 0002',version='3.5.11.11'))
        tid=self.task['objectId']
        adapter.objects={create.CFG:cfg,tid:task,create.NEW:device}
        state=dict(nodes={create.NEW:dict(path=['Device'],parentId=None,nativeTypeId=c.DEVICE_TYPE),
            create.CALL:dict(path=['Device','Plc Logic'],parentId=create.NEW),APP:dict(parentId=create.CALL,path=['Device','Plc Logic','Application']),
            create.CFG:dict(parentId=APP),tid:dict(parentId=create.CFG)})
        args=dict(applicationId=APP,taskId=tid,taskConfigurationId=create.CFG,oldProgramId=OTHER)
        adapter.task_replace_ide_version=lambda:'1.9.1.5'
        self.assertRaises(c.Rejection,adapter.task_factory_context,state,args)
        self.assertEqual(calls,[('Keep',REMARK)])
        adapter.task_replace_ide_version=lambda:'1.9.1.6'
        self.assertEqual(adapter.task_factory_context(state,args)['ideVersion'],'1.9.1.6')
        adapter.replace_task_call(tid,0,'Logic',REMARK)
        self.assertEqual(calls,[('Logic',REMARK)])
