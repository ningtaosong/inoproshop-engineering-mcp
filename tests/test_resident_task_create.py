# -*- coding: utf-8 -*-
import copy
import unittest
import test_resident_task_config as fixture
from test_resident_core import APP, OBJ, OTHER, c

CFG='30000000-0000-4000-8000-000000000002'
NEW='30000000-0000-4000-8000-000000000003'
CALL='30000000-0000-4000-8000-000000000004'

class Item(object):
    def __init__(self,**fields):self.__dict__.update(fields)

class Calls(list):
    def add(self,name,comment):self.append((name,comment))

class TaskCreateCases(unittest.TestCase):
    def setUp(self):
        self.base=fixture.TaskConfigCases('test_query_and_two_native_setters_then_noop')
        self.base.setUp()
        self.f=self.base.f;self.native=self.f.native;self.nodes=self.native.state['nodes']
        cfg=dict(self.nodes[APP],objectId=CFG,parentId=APP,path=['Application','Task Configuration'],nativeTypeId=c.TASK_CONFIG_TYPE)
        self.nodes[CFG]=cfg
        self.base.task.update(parentId=CFG,path=cfg['path']+['MainTask'])
        self.calls=[];self.fault=None
        self.native.node_order=list(self.nodes)
        self.native.task_factory_context=lambda s,a:dict(configurationId=CFG,deviceId=OTHER,
            controller=dict(type=4102,id='10f4 0002',version='3.5.11.11'))
        self.native.create_task=self.create
        self.native.initialize_task=self.period
        self.native.append_task_call=self.bind

    def create(self,cfg,name):
        self.calls.append('create')
        n=copy.deepcopy(self.base.task)
        n.update(objectId=NEW,parentId=cfg,path=self.nodes[cfg]['path']+[name],calls=[])
        n['taskFields']['priority']['value']='9'
        if self.fault=='wrong-parent':n['parentId']=APP
        self.nodes[NEW]=n;self.native.node_order.append(NEW)
        if self.fault=='factory-threw':raise ValueError('factory threw after adding task')
        return self.base.task['objectId'] if self.fault=='old-guid' else NEW

    def period(self,oid,source,ms):
        self.calls.append('period')
        self.assertEqual(source,self.base.task['objectId'])
        self.nodes[oid]['taskFields']['interval']['value']='t#%dms'%ms
        if self.fault=='watchdog':self.nodes[oid]['watchdog']['enabled']['value']=True
        if self.fault=='setter-threw':raise ValueError('period setter threw after write')

    def bind(self,oid,name):
        self.calls.append('bind')
        task=self.nodes[oid];task['calls']=[[name,'']]
        self.nodes[CALL]=dict(objectId=CALL,parentId=oid,applicationId=APP,path=task['path']+[name],
            nativeTypeId=c.TASK_CALL_TYPE,declaration=None,implementation=None,embeddedObjectTypes=[])
        self.native.node_order.append(CALL)
        if self.fault=='comment':task['calls'][0][1]='unexpected'
        if self.fault=='old-order':self.base.task['calls'].reverse()
        if self.fault=='source':self.nodes[OBJ]['implementation']+=' changed'
        if self.fault=='bind-threw':raise ValueError('bind threw after write')

    def request(self,**overrides):
        r=self.base.inspect()
        a=dict(projectId=fixture.PROJECT,taskConfigurationId=CFG,name='CycleProof058',intervalMs=50,programId=OBJ,
               expectedProgramHash=c.digest([c.normalize_source(self.nodes[OBJ]['declaration']),c.normalize_source(self.nodes[OBJ]['implementation'])]),
               expectedDiskHash=self.f.disk,expectedTaskVersion=r['configurationVersion'],expectedResidentVersion=r['residentVersion'])
        a.update(overrides)
        return self.f.call('task_create',a)

    def test_factory_defaults_ordered_calls_and_single_save(self):
        original=copy.deepcopy(self.nodes)
        r=self.request();self.assertEqual(r['status'],'succeeded',r)
        d=r['data'];self.assertTrue(d['created']);self.assertFalse(d['reopened'])
        self.assertEqual(self.calls,['create','period','bind'])
        self.assertEqual(self.native.saves,1);self.assertEqual(d['savedDiskHash'],self.f.disk)
        self.assertEqual(d['task']['rawFields']['priority'],'9')
        self.assertEqual(d['calls'],[dict(order=0,applicationId=APP,programId=OBJ,raw=['Logic',''])])
        self.assertEqual(dict((k,self.nodes[k]) for k in original),original)
        self.assertEqual(self.base.inspect()['configurationVersion'],d['configurationVersion'])

    def test_preconditions_leave_factory_untouched(self):
        for bad in (dict(name='mAinTask'),dict(taskConfigurationId=OBJ),dict(programId=CFG),
                    dict(expectedTaskVersion='0'*64),dict(expectedDiskHash='0'*64),dict(expectedProgramHash='0'*64),
                    dict(intervalMs=0),dict(intervalMs=True),dict(intervalMs=60001)):
            self.assertEqual(self.request(**bad)['status'],'conflict',bad)
        self.nodes[OTHER]['path']=['Application','loGic']
        self.assertEqual(self.request()['status'],'conflict')
        self.nodes[OTHER]['path']=['Application','Keep'];self.nodes[OBJ]['parentId']=CFG
        self.nodes[OBJ]['path']=self.nodes[CFG]['path']+['Logic']
        self.assertEqual(self.request()['status'],'conflict')
        self.assertEqual(self.calls,[]);self.assertEqual(self.native.saves,0)

    def test_partial_and_unrelated_mutations_freeze_without_save(self):
        for fault in ('factory-threw','old-guid','wrong-parent','setter-threw','watchdog','bind-threw','comment','old-order','source'):
            self.setUp();self.fault=fault
            result=self.request();self.assertEqual(result['status'],'unknown',fault)
            self.assertTrue(result['data']['firstError']['dispatched'])
            self.assertEqual(self.native.saves,0)
            self.assertRaises(c.Conflict,self.base.inspect)

    def test_incomplete_save_receipt_keeps_real_save_count(self):
        self.f.failure='save-receipt.json'
        result=self.request();self.assertEqual(result['status'],'unknown')
        self.assertEqual(self.native.saves,1);self.assertEqual(result['data']['saveCalls'],1)
        self.assertRaises(c.Conflict,self.base.inspect)

    def test_native_factory_controller_setters_and_call_interface(self):
        adapter=c.NativeProjectAdapter(None,'test.project',None,None)
        adapter.handle=0
        ident=Item(type=4102,id='10f4 0002',version='3.5.11.11')
        cfg=Item(guid=CFG,is_task_configuration=True)
        task=Item(handle=0,guid=NEW,parent=cfg,get_name=lambda:'Proof',is_task=True,pous=Calls())
        factory_calls=[]
        def create(name):
            factory_calls.append(name)
            return task
        cfg.create_task=create
        old=Item(kind_of_task=object())
        adapter.objects={CFG:cfg,OBJ:old,OTHER:Item(is_device=True,get_device_identification=lambda:ident)}
        app_path=['Device','Plc Logic','Application']
        s=dict(nodes={OTHER:dict(path=['Device'],parentId=None,nativeTypeId=c.DEVICE_TYPE),
                      CALL:dict(path=app_path[:-1],parentId=OTHER),APP:dict(path=app_path,parentId=CALL),
                      OBJ:dict(path=['old'],parentId=CFG),CFG:dict(path=app_path+['Tasks'],parentId=APP)})
        a=dict(applicationId=APP,taskConfigurationId=CFG)
        context=adapter.task_factory_context(s,a)
        self.assertEqual(context['controller'],dict(type=4102,id='10f4 0002',version='3.5.11.11'))
        ident.version='other'
        self.assertRaises(c.Rejection,adapter.task_factory_context,s,a)
        ident.version='3.5.11.11';cfg.is_task_configuration=False
        self.assertRaises(c.Rejection,adapter.task_factory_context,s,a)
        self.assertEqual(factory_calls,[])
        cfg.is_task_configuration=True
        self.assertEqual(adapter.create_task(CFG,'Proof'),NEW)
        for k,wrong in [('handle',1),('is_task',False),('parent',Item(guid=OTHER)),('get_name',lambda:'Other'),('pous',[('Other','')])]:
            original=getattr(task,k);setattr(task,k,wrong)
            self.assertRaises(ValueError,adapter.create_task,CFG,'Proof');setattr(task,k,original)
        adapter.objects[NEW]=task;adapter.initialize_task(NEW,OBJ,50)
        self.assertIs(task.kind_of_task,old.kind_of_task);self.assertEqual(task.interval,'t#50ms')
        adapter.append_task_call(NEW,'Logic');self.assertEqual(task.pous,[('Logic','')])

    def test_public_controller_or_configuration_changes_during_creation(self):
        device_id='30000000-0000-4000-8000-000000000008'
        logic_id='30000000-0000-4000-8000-000000000009'
        for stage in ('binding','save'):
            self.setUp()
            for n in self.nodes.values():n['path']=['Device','Plc Logic']+n['path']
            self.nodes[APP]['parentId']=logic_id
            device=dict(self.nodes[APP],objectId=device_id,path=['Device'],applicationId=None,parentId=None,nativeTypeId=c.DEVICE_TYPE)
            self.nodes[device_id]=device
            self.nodes[logic_id]=dict(device,objectId=logic_id,parentId=device_id,path=['Device','Plc Logic'],nativeTypeId=logic_id)
            self.native.node_order=list(self.nodes)
            ident=Item(type=4102,id='10f4 0002',version='3.5.11.11')
            cfg=Item(is_task_configuration=True,create_task=self.create)
            adapter=c.NativeProjectAdapter(None,'test.project',None,None)
            adapter.objects={CFG:cfg,device_id:Item(is_device=True,get_device_identification=lambda:ident)}
            self.native.task_factory_context=adapter.task_factory_context
            if stage=='binding':
                def bind(oid,name):
                    self.bind(oid,name);ident.version='changed after bind'
                self.native.append_task_call=bind
            else:
                save=self.native.on_save
                def changed():
                    save();cfg.is_task_configuration=False
                self.native.on_save=changed
            result=self.request()
            self.assertEqual(result['status'],'unknown',result)
            self.assertEqual(self.native.saves,int(stage=='save'))
            self.assertRaises(c.Conflict,self.base.inspect)
