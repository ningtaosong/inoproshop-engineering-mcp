# -*- coding: utf-8 -*-
import copy
import unittest
import test_resident_task_create as create
from test_resident_core import APP, OBJ, c


class TaskAppendCases(unittest.TestCase):
    def setUp(self):
        self.fixture=create.TaskCreateCases('test_factory_defaults_ordered_calls_and_single_save')
        self.fixture.setUp()
        self.task=self.fixture.base.task
        self.task['calls']=[['Keep',u'保留备注\r\n第二行'],['App.Keep','None']]
        self.original_leaf='40000000-0000-4000-8000-000000000001'
        self.new_leaf='40000000-0000-4000-8000-000000000004'
        for key,row in zip([self.original_leaf,'40000000-0000-4000-8000-000000000002'],self.task['calls']):
            self.fixture.nodes[key]=c.task_call_node(self.task,row[0],key)
        self.fixture.native.node_order=list(self.fixture.nodes)
        self.fixture.native.append_task_call=self.append
        self.fault=None
        self.adds=0

    def append(self,oid,name):
        self.adds+=1
        self.assertEqual(oid,self.task['objectId'])
        self.task['calls'].append([name,''])
        if self.fault=='partial':raise ValueError('add failed after changing the list')
        nodes=self.fixture.nodes
        if self.fault!='stable':
            old=nodes.pop(self.original_leaf)
            nodes[self.new_leaf]=dict(old,objectId=self.new_leaf)
            if self.fault=='missing':del nodes[self.new_leaf]
            if self.fault=='old-source':nodes[self.new_leaf]['implementation']='not empty'
            if self.fault=='old-parent':nodes[self.new_leaf]['parentId']=APP
            if self.fault=='non-leaf':nodes[create.OTHER]['parentId']=self.new_leaf
        nodes[create.CALL]=dict(objectId=create.CALL,parentId=oid,applicationId=APP,
            path=self.task['path']+[name],nativeTypeId=c.TASK_CALL_TYPE,declaration=None,implementation=None,embeddedObjectTypes=[])
        self.fixture.native.node_order=list(nodes)
        if self.fault=='order':self.task['calls'].reverse()
        if self.fault=='comment':self.task['calls'][0][1]=''
        if self.fault=='parent':nodes[create.CALL]['parentId']=create.CFG
        if self.fault=='source':nodes[OBJ]['implementation']+='other'

    def request(self,**changes):
        f=self.fixture
        current=f.base.inspect()
        args=dict(projectId=create.fixture.PROJECT,taskId=self.task['objectId'],taskConfigurationId=create.CFG,programId=OBJ,
                  expectedProgramHash=f.f.read()['data']['contentHash'],expectedDiskHash=f.f.disk,
                  expectedResidentVersion=current['residentVersion'],expectedTaskVersion=current['configurationVersion'])
        args.update(changes)
        return f.f.call('task_call_append',args)

    def test_appends_one_raw_call_and_preserves_every_old_node(self):
        original=copy.deepcopy(self.fixture.nodes)
        result=self.request()
        self.assertEqual(result['status'],'succeeded',result)
        d=result['data']
        self.assertEqual(d['appendedCall'],dict(order=2,programId=OBJ,raw=['Logic','']))
        self.assertEqual(d['afterAppend'],d['after'])
        self.assertFalse(d['reopened'])
        self.assertEqual(d['saveCalls'],1)
        original[self.task['objectId']]['calls'].append(['Logic',''])
        original[self.new_leaf]=dict(original.pop(self.original_leaf),objectId=self.new_leaf)
        for oid,node in original.items():self.assertEqual(node,self.fixture.nodes[oid])
        self.assertEqual(self.request()['status'],'conflict')
        self.assertEqual((self.adds,self.fixture.native.saves),(1,1))

    def test_stale_versions_unresolved_or_qualified_duplicate_prevent_native_add(self):
        for change in (dict(expectedDiskHash='0'*64),dict(expectedTaskVersion='0'*64),
                       dict(expectedProgramHash='0'*64),dict(taskConfigurationId=OBJ),dict(taskId=create.CFG)):
            self.assertEqual(self.request(**change)['status'],'conflict',change)
        for name in ('Application.LoGic','Bad[0]','Other\n'):
            self.task['calls'][0][0]=name
            self.assertEqual(self.request()['status'],'conflict',name)
        self.task['calls'][0][0]='Keep'
        self.task['taskFields']['kind_of_task']['value']='Event'
        self.assertEqual(self.request()['status'],'conflict')
        self.assertEqual((self.adds,self.fixture.native.saves),(0,0))

    def test_uncertain_native_add_and_receipt_preserve_real_save_count(self):
        for fault in ('partial','order','comment','parent','source','missing','old-source','old-parent','non-leaf','save-receipt.json'):
            self.setUp();self.fault=fault
            if fault=='save-receipt.json':self.fixture.f.failure=fault
            result=self.request()
            self.assertEqual(result['status'],'unknown',fault)
            self.assertTrue(result['data']['firstError']['dispatched'])
            self.assertEqual(self.adds,1)
            self.assertEqual(self.fixture.native.saves,1 if fault=='save-receipt.json' else 0)
            self.assertRaises(c.Conflict,self.fixture.base.inspect)

    def test_unchanged_call_ids_and_ambiguous_replacement(self):
        self.fault='stable'
        self.assertEqual(self.request()['status'],'succeeded')
        self.assertIn(self.original_leaf,self.fixture.nodes)
        self.setUp()
        original=self.fixture.nodes[self.original_leaf]
        self.task['calls'].append(['Keep','different remark'])
        duplicate='40000000-0000-4000-8000-000000000003'
        self.fixture.nodes[duplicate]=dict(original,objectId=duplicate)
        self.fixture.native.node_order=list(self.fixture.nodes)
        result=self.request()
        self.assertEqual(result['status'],'conflict',result)
        self.assertEqual(result['error']['message'],'Expected one native call leaf for each distinct call path')
        self.assertEqual((self.adds,self.fixture.native.saves),(0,0))

    def test_native_append_uses_existing_task_under_verified_configuration(self):
        adapter=c.NativeProjectAdapter(None,'offline.project',None,None)
        cfg=create.Item(guid=create.CFG,is_task_configuration=True)
        task_id=self.task['objectId']
        task=create.Item(is_task=True,parent=cfg,pous=create.Calls([('Keep','None')]))
        device=create.Item(is_device=True,get_device_identification=lambda:create.Item(type=4102,id='10f4 0002',version='3.5.11.11'))
        device_id,logic_id=create.NEW,create.CALL
        adapter.objects={create.CFG:cfg,task_id:task,device_id:device}
        state=dict(nodes={device_id:dict(path=['Device'],parentId=None,nativeTypeId=c.DEVICE_TYPE),
            logic_id:dict(path=['Device','Plc Logic'],parentId=device_id),
            APP:dict(parentId=logic_id,path=['Device','Plc Logic','Application']),
            create.CFG:dict(parentId=APP),task_id:dict(parentId=create.CFG)})
        args=dict(applicationId=APP,taskConfigurationId=create.CFG,taskId=task_id)
        self.assertEqual(adapter.task_factory_context(state,args)['configurationId'],create.CFG)
        adapter.append_task_call(task_id,'Logic')
        self.assertEqual(task.pous,[('Keep','None'),('Logic','')])
        for key,bad in [('parent',create.Item(guid=OBJ)),('is_task',False),('pous',[])]:
            old=getattr(task,key);setattr(task,key,bad)
            self.assertRaises(c.Rejection,adapter.task_factory_context,state,args)
            setattr(task,key,old)
