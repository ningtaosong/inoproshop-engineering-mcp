# -*- coding: utf-8 -*-
import copy
import io
import json
import unittest
import test_resident_core as fixture
from test_resident_core import APP, OBJ, c

PROJECT='30000000-0000-4000-8000-000000000001'

class TaskConfigCases(unittest.TestCase):
    def setUp(self):
        self.f=fixture.Cases('test_many_separate_requests_same_handle')
        self.f.setUp()
        with io.open(fixture.ARCHIVED_FIXTURE,encoding='utf8') as f:
            nodes=json.load(f)['snapshots'][1]['dependencies']['nodes']
        self.task=next(n for n in nodes.values() if 'taskFields' in n)
        self.task.update(applicationId=APP,parentId=APP,path=['Application','MainTask'],
                         calls=[['Logic',u'保留备注'],['Keep','']])
        self.f.native.state['nodes'][self.task['objectId']]=self.task
        self.f.native.node_order=list(self.f.native.state['nodes'])
        self.f.native.method_file_writable=lambda:None
        self.setters=[]
        self.failure=None
        def setter(oid,field,value):
            self.assertEqual(oid,self.task['objectId'])
            self.setters.append((field,value))
            self.task['taskFields'][field]['value']=value
            if self.failure==field:raise ValueError('setter failed after write')
            if self.failure=='reorder':self.task['calls'].reverse()
            if self.failure=='watchdog':self.task['watchdog']['enabled']['value']=True
            return value
        self.f.native.set_task_field=setter

    def inspect(self):
        return self.f.call('tasks',{'projectId':PROJECT})['data']

    def update(self,**patch):
        current=self.inspect()
        args=dict(projectId=PROJECT,taskId=self.task['objectId'],expectedDiskHash=self.f.disk,
                  expectedResidentVersion=current['residentVersion'],expectedTaskVersion=current['configurationVersion'])
        args.update(patch)
        return self.f.call('task_update',args)

    def test_query_and_two_native_setters_then_noop(self):
        before=copy.deepcopy(self.f.native.state)
        initial=self.inspect()
        self.assertEqual(initial['tasks'][0]['watchdog']['enabled'],'False')
        self.assertEqual(initial['tasks'][0]['rawFields']['core_binding'],'-2')
        self.assertEqual(initial['tasks'][0]['rawCalls'],self.task['calls'])
        self.assertEqual(self.f.native.saves,0)
        changed=self.update(intervalMs=1,priority=0)
        self.assertEqual(changed['status'],'succeeded',changed)
        self.assertEqual(self.setters,[('interval','t#1ms'),('priority','0')])
        self.assertEqual(self.f.native.saves,1)
        expected=before['nodes'][self.task['objectId']]['taskFields']
        expected['priority']['value']='0';expected['interval']['value']='t#1ms'
        self.assertEqual(before,self.f.native.state)
        self.assertEqual(self.inspect()['configurationVersion'],changed['data']['taskConfigurationVersion'])
        noop=self.update(priority=0)
        self.assertTrue(noop['data']['noOp'])
        self.assertNotIn('dispatch.json',self.f.records)
        self.assertEqual((len(self.setters),self.f.native.saves),(2,1))
        self.assertEqual(self.update(intervalMs=60000)['status'],'succeeded')
        self.assertEqual(self.update(priority=31)['status'],'succeeded')
        self.assertEqual(self.setters[-2:],[('interval','t#60000ms'),('priority','31')])

    def test_invalid_request_does_not_reach_setter(self):
        for patch in ({},{'priority':True},{'priority':32},{'intervalMs':0},{'intervalMs':60001},
                      {'priority':1,'expectedTaskVersion':'0'*64},{'priority':1,'expectedDiskHash':'0'*64},
                      {'priority':1,'taskId':OBJ}):
            self.assertEqual(self.update(**patch)['status'],'conflict')
        for field,value in [('interval','t#2s'),('priority','-1'),('interval','0'),('interval_unit','us'),('kind_of_task','Event')]:
            scalar=self.task['taskFields'][field];old=scalar['value'];scalar['value']=value
            self.assertEqual(self.update(priority=2)['status'],'conflict')
            scalar['value']=old
        self.assertEqual((self.setters,self.f.native.saves),([],0))

    def test_partial_second_setter_freezes_without_save(self):
        self.failure='priority'
        r=self.update(intervalMs=10,priority=2)
        self.assertEqual(r['status'],'unknown')
        self.assertEqual(r['data']['firstError']['phase'],'task-set-priority')
        self.assertIn('task-set-interval-end.json',self.f.records)
        self.assertNotIn('task-set-priority-end.json',self.f.records)
        self.assertEqual(self.f.native.saves,0)
        self.assertRaises(c.Conflict,self.inspect)

    def test_first_setter_exception_after_write_freezes_without_save(self):
        self.failure='interval'
        result=self.update(intervalMs=12,priority=2)
        self.assertEqual(result['status'],'unknown')
        self.assertEqual(self.setters,[('interval','t#12ms')])
        self.assertNotIn('task-set-priority-start.json',self.f.records)
        self.assertEqual(self.f.native.saves,0)
        self.assertRaises(c.Conflict,self.inspect)

    def test_other_fields_and_calls_cannot_change(self):
        for fault in ['reorder','watchdog']:
            self.setUp()
            self.failure=fault
            self.assertEqual(self.update(priority=2)['status'],'unknown')
            self.assertEqual(self.f.native.saves,0)
            self.assertRaises(c.Conflict,self.inspect)
