# -*- coding: utf-8 -*-
from __future__ import unicode_literals
import copy
import os
import sys
import unittest
import uuid
sys.path.insert(0,os.path.join(os.path.dirname(__file__),'../bridge'))
import resident_core as c
import library_reference as reader
from test_resident_core import PublicAdapterCases, APP

class Ref(object):
    id='1';name='direct';namespace='';is_managed=False;system_library=False
    optional=False;qualified_only=False;is_placeholder=True;placeholder_name='Demo'
    default_resolution='Lib, *';effective_resolution='Lib, 1.0';resolution_info='';resolver_guid=None
    is_redirected=False
    def get_redirection(self):return None

class LibraryCases(unittest.TestCase):
    def setUp(self):
        base=PublicAdapterCases('test_public_open_once_and_owned_replace')
        base.setUp()
        self.adapter=base.adapter
        self.adapter.snapshot()
        self.app=self.adapter.objects[APP]
        self.manager=type(base.item)(str(uuid.uuid4()),'Manager',reader.LIB_MANAGER_TYPE)
        self.manager.is_libman=True
        self.ref=Ref()
        self.manager.references=[self.ref,self.ref]
        self.app.children.append(self.manager)
        self.captures=0
        self.evidence={}
        def native(*args):
            self.captures+=1
            return reader.direct_library_inventory(*args)
        self.adapter.library_reader=native
        self.session=c.ResidentSession(self.adapter,lambda:'a'*64,lambda k,v:self.evidence.update({k:copy.deepcopy(v)}))
    def call(self,**changes):
        args=dict(projectId='10000000-0000-4000-8000-000000000012',applicationId=APP,targetKind='application',offset=0,limit=1,maxReferences=2000)
        args.update(changes)
        return self.session.handle(dict(operationId=str(uuid.uuid4()),command='libraries',args=args))
    def test_owned_inventory_and_continuation(self):
        first=self.call();self.assertEqual(first['status'],'succeeded',first)
        data=first['data'];inventory=data['libraryInventory']
        self.assertEqual(self.evidence['before.json'],self.evidence['library-after.json'])
        self.assertEqual(inventory['managers'][0]['managerId'],self.manager.guid)
        fields=inventory['references'][0]['rawFields']
        self.assertEqual((fields['explicit_redirection'],fields['namespace'],fields['default_resolution'],fields['effective_resolution']),(None,'','Lib, *','Lib, 1.0'))
        continuation=dict(expectedVersion='b'*64,librarySourceOperationId=first['operationId'],libraryCaptureHash=data['libraryCaptureHash'])
        for args in [dict(offset=1),dict(fieldRead=dict(referenceIndex=0,field='default_resolution',offset=0,limit=2))]:
            page=self.call(**dict(continuation,**args))
            self.assertEqual(page['status'],'succeeded',page)
            self.assertEqual(page['data']['libraryInventory'],inventory)
            self.assertEqual(page['data']['readOrigin']['inventoryOperationId'],first['operationId'])
            self.assertEqual(page['data']['saveCalls'],0)
        self.assertEqual(self.captures,1)
        self.assertEqual(self.call(**dict(continuation,librarySourceOperationId=str(uuid.uuid4())))['status'],'conflict')
        self.assertEqual(self.call(**dict(continuation,libraryCaptureHash='0'*64))['status'],'conflict')
        self.assertEqual(self.call(**dict(continuation,maxReferences=1))['status'],'conflict')
        self.assertEqual(self.call(maxReferences=1)['data']['libraryInventory']['scope']['truncated'],True)
        self.ref.name='changed'
        self.assertEqual(self.call(**continuation)['status'],'conflict')
    def test_read_error_is_distinct_from_empty_or_null(self):
        class Temporary(Ref):
            @property
            def effective_resolution(self):raise ValueError('getter unavailable during library inspection')
        def capture(*args):
            self.manager.references=[Temporary(),self.ref]
            try:return reader.direct_library_inventory(*args)
            finally:self.manager.references=[self.ref,self.ref]
        self.adapter.library_reader=capture
        first=self.call();self.assertEqual(first['status'],'succeeded',first)
        inventory=first['data']['libraryInventory'];r=inventory['references'][0]
        self.assertEqual(r['unavailableFields'],[dict(field='effective_resolution',reason='getter unavailable during library inspection')])
        self.assertIsNone(r['rawFields']['effective_resolution'])
        self.assertFalse(inventory['scope']['fieldReadComplete']);self.assertTrue(inventory['scope']['enumerationComplete'])
    def test_source_change_during_getters_refused(self):
        def capture(*args):
            result=reader.direct_library_inventory(*args)
            self.app.children[0].textual_implementation.text='changed'
            return result
        self.adapter.library_reader=capture
        result=self.call()
        self.assertEqual(result['status'],'conflict',result)
        self.assertIsNotNone(self.session.poison)
        self.assertEqual(result['data']['saveCalls'],0)
