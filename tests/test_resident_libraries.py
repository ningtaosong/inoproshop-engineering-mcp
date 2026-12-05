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

class Installed(object):
    displayname='库😀, 1';company='厂商';title='库😀';version='1';default_namespace=''

class Repository(object):
    repositories=[]
    def __init__(self,rows):
        self.rows=rows
        self.calls=[]
    def get_all_libraries(self,hide_shadowed):
        self.calls.append(hide_shadowed)
        return self.rows
    def get_file_path(self,row):return '库😀.library'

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
    def catalog(self,**args):
        return self.session.handle(dict(operationId=str(uuid.uuid4()),command='catalog',args=dict(args,applicationId=APP)))
    def setup_add(self):
        self.manager.references=[]
        self.installed=Installed()
        self.installed.displayname='Math 数学😀, 1'
        self.installed.default_namespace='MATH'
        self.repo=Repository([self.installed])
        def catalog(with_native=False):
            result=reader.read_installed_inventory(self.repo,c.text_type)
            return result if with_native else result[0]
        def managed(manager,inventory,row):
            if not reader.complete_library_inventory(inventory):raise c.Rejection('Incomplete direct library inventory')
            return reader.direct_managed_identities(manager,row,self.repo,c.text_type)
        self.adapter.catalog_reader=catalog
        self.adapter.managed_reader=managed
        self.adapter.method_file_writable=lambda:None
        self.adapter.method_permission=lambda oid:self.assertEqual(oid,self.manager.guid)
        self.disk='a'*64
        self.writes=0
        self.saves=0
        def add(library):
            self.assertIs(library,self.installed)
            self.writes+=1
            ref=Ref()
            ref.id='1205';ref.name=library.displayname;ref.namespace=library.default_namespace
            ref.is_managed=True;ref.is_placeholder=False;ref.managed_library=library
            self.manager.references.append(ref)
        self.manager.add_library=add
        project=self.adapter.project
        project.dirty=False
        def save():
            self.saves+=1
            self.disk='b'*64
        project.save=save
        def authorize(ready):
            return dict(scheme=ready['scheme'],beforeDisk=ready['beforeDisk'],requestHash=ready['requestHash'],readyHash=c.digest(ready))
        self.session=c.ResidentSession(self.adapter,lambda:self.disk,lambda n,v:self.evidence.update({n:copy.deepcopy(v)}),authorize_save=authorize)

    def add_request(self,command='add_library',**change):
        inv=self.call()['data']
        cat=self.catalog()['data']['catalogInventory']
        self.evidence.clear()
        args=dict(applicationId=APP,projectId='10000000-0000-4000-8000-000000000012',targetKind='application',
            managerId=self.manager.guid,maxReferences=2000,expectedDiskHash=self.disk,expectedResidentVersion=inv['residentVersion'],
            expectedReferenceVersion=inv['libraryInventory']['configurationVersion'],referenceCaptureHash=inv['libraryCaptureHash'],
            installedIdentity=cat['entries'][0]['identity'],expectedCatalogVersion=cat['catalogVersion'],expectedNamespace='MATH')
        if command=='resolve_placeholder':
            del args['expectedNamespace']
            args.update(placeholderReferenceId=self.ref.id,expectedPlaceholderVersion=inv['libraryInventory']['placeholderConfigurationVersion'],
                expectedExplicitRedirection=self.ref.get_redirection())
        args.update(change)
        return self.session.handle(dict(command=command,operationId=str(uuid.uuid4()),requestId='native-add',directory='fixture',
            savePolicy='resident-confirmed-change-save-v1',initialDisk=dict(diskHash=self.disk),args=args))

    def setup_placeholder(self):
        self.setup_add()
        self.adapter.placeholder_complete=reader.complete_placeholder_inventory
        ref=self.ref
        ref.name='#Demo';ref.namespace='MATH'
        ref.effective_resolution=u'None';ref.resolution_info=None
        ref.explicit=None
        ref.get_redirection=lambda:ref.explicit
        def redirect(display):
            self.writes+=1
            ref.explicit=display;ref.is_redirected=True
            ref.effective_resolution=display;ref.resolution_info=u'占位符重定向解析'
        ref.set_redirection=redirect
        self.manager.references=[ref]

    def setup_clear(self,effective=None):
        self.setup_placeholder()
        self.adapter.clear_reader=reader.clear_reference_read
        self.adapter.task_replace_ide_version=lambda:'1.9.1.6'
        item=type(self.manager)
        logic=item(str(uuid.uuid4()),'Plc Logic',str(uuid.uuid4()),[self.app])
        device=item(str(uuid.uuid4()),'AM610',c.DEVICE_TYPE,[logic])
        device.is_device=True
        self.ident=type('Identification',(object,),dict(type=4102,id='10f4 0002',version='3.5.11.11'))()
        device.get_device_identification=lambda:self.ident
        self.adapter.project.get_children=lambda recursive:[device]
        ref=self.ref
        ref.name='#CAA Mathematics';ref.placeholder_name='CAA Mathematics'
        ref.default_resolution=reader.CLEAR_DEFAULT
        ref.explicit=reader.CLEAR_OVERRIDE;ref.is_redirected=True
        ref.effective_resolution=ref.explicit;ref.resolution_info='application override'
        def clear(value):
            self.assertIsNone(value)
            self.writes+=1
            ref.explicit=None;ref.is_redirected=False
            ref.effective_resolution=effective;ref.resolution_info=u'设备解析'
        ref.set_redirection=clear

    def clear_request(self,**overrides):
        page=self.call()['data'];inv=page['libraryInventory']
        args=dict(applicationId=APP,projectId=inv['projectId'],targetKind='application',managerId=self.manager.guid,
            maxReferences=2000,expectedDiskHash=self.disk,expectedResidentVersion=page['residentVersion'],
            referenceCaptureHash=page['libraryCaptureHash'],expectedReferenceVersion=inv['configurationVersion'],
            expectedPlaceholderVersion=inv['placeholderConfigurationVersion'],placeholderReferenceId=self.ref.id,
            expectedExplicitRedirection=reader.CLEAR_OVERRIDE)
        args.update(overrides);self.evidence.clear()
        return self.session.handle(dict(command='clear_placeholder',operationId=str(uuid.uuid4()),requestId='native-clear',
            directory='fixture',savePolicy='resident-confirmed-change-save-v1',initialDisk=dict(diskHash=self.disk),args=args))

    def test_clear_retains_actual_native_resolution_and_rejects_fresh_repeat(self):
        for value,kind in [(None,'native-null'),('','empty-text'),('None','literal-None'),('different device resolution','text')]:
            self.setUp();self.setup_clear(value)
            result=self.clear_request();self.assertEqual(result['status'],'succeeded',result)
            d=result['data'];f=d['targetAfter']['rawFields']
            self.assertIsNone(f['explicit_redirection']);self.assertIs(f['is_redirected'],False)
            self.assertEqual(f['default_resolution'],reader.CLEAR_DEFAULT)
            self.assertEqual(d['resolution']['effectiveResolution'],value);self.assertEqual(d['resolution']['valueState'],kind)
            self.assertEqual(d['resolution']['loadedStatus'],'not-independently-verified')
            self.assertFalse(d['reopened']);self.assertFalse(d['buildApplicable'])
            self.assertEqual(self.evidence['save-read-first.json'],self.evidence['save-read-second.json'])
            self.assertEqual(self.repo.calls,[])
            self.assertNotIn('clear-handle-read.json',self.evidence)
            rejected=self.clear_request();self.assertEqual(rejected['status'],'conflict',rejected)
            self.assertEqual((self.writes,self.saves),(1,1));self.assertNotIn('dispatch.json',self.evidence)

    def test_clear_preconditions_reject_before_native_setter(self):
        for fault in ('ide','device','default','effective','managed','system','qualified','optional','name','namespace','typed','version','disk'):
            self.setUp();self.setup_clear();args={}
            if fault=='ide':self.adapter.task_replace_ide_version=lambda:'1.9.2'
            elif fault=='device':self.ident.id='other'
            elif fault=='default':self.ref.default_resolution='other'
            elif fault=='effective':self.ref.effective_resolution='other'
            elif fault=='name':self.ref.name='#Other'
            elif fault=='namespace':self.ref.namespace='X'
            elif fault=='typed':self.ref.resolution_info=123
            elif fault=='version':args['expectedPlaceholderVersion']='f'*64
            elif fault=='disk':args['expectedDiskHash']='f'*64
            else:setattr(self.ref,{'managed':'is_managed','system':'system_library','qualified':'qualified_only','optional':'optional'}[fault],True)
            result=self.clear_request(**args);self.assertEqual(result['status'],'conflict',(fault,result))
            self.assertNotIn('dispatch.json',self.evidence);self.assertEqual((self.writes,self.saves),(0,0))

    def test_clear_binds_the_two_distinct_installed_files_before_save(self):
        def handle(key,file):
            return type('Library',(),dict(handle=key,path=file,primary=False,library=True))()
        for fault in ('ok','duplicate-display','duplicate-file','wrong-version','wrong-old','wrong-new','primary','extra',
                      'unchanged-key','other-node','missing-owner','catalog-incomplete','getter-source','getter-disk','saved-drift'):
            self.setUp();self.setup_clear(reader.CLEAR_DEFAULT)
            rows=[];files=[]
            for version,display in [('3.5.7.0',reader.CLEAR_OVERRIDE),('3.5.11.0',reader.CLEAR_DEFAULT)]:
                lib=Installed();lib.displayname=display;lib.company='CAA Technical Workgroup';lib.title='CAA Mathematics'
                lib.version=version;lib.default_namespace='MATH';lib.file=os.path.abspath('math-'+version+'.library')
                rows.append(lib);files.append(lib.file)
            repo=Repository(rows);repo.get_file_path=lambda lib:lib.file
            if fault in ('duplicate-display','duplicate-file'):
                extra=copy.copy(rows[1])
                if fault=='duplicate-display':extra.file=os.path.abspath('another.library')
                else:extra.displayname='Another library'
                rows.append(extra)
            if fault=='wrong-version':rows[1].version='3.5.7.0'
            old=handle(81,os.path.abspath('wrong-old.library') if fault=='wrong-old' else files[0])
            new=handle(81 if fault=='unchanged-key' else 82,os.path.abspath('wrong-new.library') if fault=='wrong-new' else files[1])
            if fault=='primary':new.primary=True
            self.adapter.projects.all.append(old)
            self.adapter.observe_ownership=lambda raw:None if fault=='missing-owner' else dict(name='ownership-0001.json',sha256=c.digest(raw))
            def capture():
                result=reader.read_installed_inventory(repo,c.text_type)[0]
                if fault=='catalog-incomplete':result['enumerationComplete']=False
                if fault=='getter-source':self.app.children[0].textual_implementation.text+=' changed'
                if fault=='getter-disk':self.disk='c'*64
                return result
            self.adapter.catalog_reader=capture
            clear=self.ref.set_redirection
            def switch(value):
                clear(value);self.adapter.projects.all.remove(old);self.adapter.projects.all.append(new)
                if fault=='extra':self.adapter.projects.all.append(handle(83,os.path.abspath('other.library')))
                if fault=='other-node':self.app.children[0].textual_implementation.text+=' changed'
            self.ref.set_redirection=switch
            if fault=='saved-drift':
                save=self.adapter.project.save
                def drift():
                    save();new.path=files[0]
                self.adapter.project.save=drift
            result=self.clear_request()
            if fault=='ok':
                self.assertEqual(result['status'],'succeeded',result)
                proof=self.evidence['clear-handle-read.json']
                self.assertEqual(repo.calls,[False]);self.assertEqual(proof['state'],self.evidence['after.json']['state'])
                self.assertEqual(c.digest(proof),result['data']['clearHandleReadHash'])
                self.assertEqual(self.evidence['save-read-first.json'],self.evidence['save-read-second.json'])
            else:self.assertEqual(result['status'],'unknown',(fault,result))
            self.assertEqual((self.writes,self.saves),(1,int(fault in ('ok','saved-drift'))),fault)

    def test_clear_preserves_partial_setter_and_rejects_unrelated_state_and_missing_save(self):
        for fault in ('partial','source','override','disk','save','saved-default'):
            self.setUp();self.setup_clear('device')
            original=self.ref.set_redirection
            def edit(value):
                original(value)
                if fault=='partial':raise RuntimeError('setter failed after modification')
                if fault=='source':self.app.children[0].textual_implementation.text+=' changed'
                if fault=='override':self.ref.explicit='None'
                if fault=='disk':self.disk='c'*64
            self.ref.set_redirection=edit
            save=self.adapter.project.save
            def storing():
                save()
                if fault=='save':raise RuntimeError('save failed after invocation')
                if fault=='saved-default':self.ref.default_resolution='other'
            self.adapter.project.save=storing
            result=self.clear_request();self.assertEqual(result['status'],'unknown',(fault,result))
            self.assertEqual((self.writes,self.saves),(1,int(fault in ('save','saved-default'))))
            self.assertNotIn('save-receipt.json',self.evidence)

    def test_resolve_placeholder_saves_and_exact_override_is_noop(self):
        for old in (None,'old explicit'):
            self.setUp();self.setup_placeholder()
            if old:
                self.ref.explicit=old;self.ref.is_redirected=True;self.ref.effective_resolution=old
            first=self.add_request('resolve_placeholder')
            self.assertEqual(first['status'],'succeeded',first)
            data=first['data']
            self.assertEqual(data['targetBefore']['rawFields']['explicit_redirection'],old)
            self.assertEqual(data['targetAfter']['rawFields']['explicit_redirection'],self.installed.displayname)
            self.assertEqual(data['targetAfter']['rawFields']['default_resolution'],self.ref.default_resolution)
            self.assertNotEqual(data['beforePlaceholderVersion'],data['placeholderVersion'])
            self.assertEqual(self.evidence['save-read-first.json'],self.evidence['save-read-second.json'])
            self.assertFalse(data['reopened'])
            second=self.add_request('resolve_placeholder')
            self.assertEqual(second['status'],'succeeded',second)
            self.assertTrue(second['data']['noOp'])
            self.assertEqual(second['data']['targetBefore'],second['data']['targetAfter'])
            self.assertEqual(self.evidence['library-after.json'],self.evidence['before.json'])
            self.assertEqual((self.writes,self.saves),(1,1))
            self.assertNotIn('dispatch.json',self.evidence)

    def test_resolve_placeholder_rejects_unowned_or_stale_without_dispatch(self):
        for fault in ('system','managed','effective','resolver','namespace','stale','expected','duplicate'):
            self.setUp();self.setup_placeholder()
            args={}
            if fault=='system':self.ref.system_library=True
            if fault=='managed':self.ref.is_managed=True
            if fault=='effective':self.ref.effective_resolution=self.installed.displayname
            if fault=='resolver':self.ref.resolution_info=u'设备解析'
            if fault=='namespace':self.ref.namespace='OTHER'
            if fault=='stale':args['expectedPlaceholderVersion']='e'*64
            if fault=='expected':args['expectedExplicitRedirection']='other'
            if fault=='duplicate':self.manager.references.append(self.ref)
            result=self.add_request('resolve_placeholder',**args)
            self.assertEqual(result['status'],'conflict',(fault,result))
            self.assertNotIn('dispatch.json',self.evidence)
            self.assertEqual((self.writes,self.saves),(0,0))

    def test_resolve_releases_only_the_previous_explicit_library_on_version_switch(self):
        def handle(key,file):return type('Library',(),dict(handle=key,path=file,primary=False,library=True))()
        for fault in ('none','wrong-old','old-namespace','ambiguous-catalog','duplicate-open','no-explicit',
                      'release-only','reuse-key','wrong-new','extra-open','lost-other','changed-other','saved-drift'):
            self.setUp();self.setup_placeholder()
            old=Installed();old.displayname='Math 0';old.default_namespace='MATH';old.version='0'
            self.repo.rows.append(old)
            old_file=os.path.abspath('Math-0.library');new_file=os.path.abspath('Math-1.library')
            self.repo.get_file_path=lambda lib:new_file if lib is self.installed else old_file
            if fault=='old-namespace':old.default_namespace='OTHER'
            if fault=='ambiguous-catalog':
                duplicate=copy.copy(old);duplicate.company='Other company';self.repo.rows.append(duplicate)
            if fault!='no-explicit':
                self.ref.explicit=old.displayname;self.ref.effective_resolution=old.displayname;self.ref.is_redirected=True
            projects=self.adapter.projects.all
            prior=handle(5,os.path.abspath('other.library') if fault=='wrong-old' else old_file)
            other=handle(6,old_file if fault=='duplicate-open' else os.path.abspath('keep.library'))
            projects.extend([prior,other])
            redirect=self.ref.set_redirection
            def switch(display):
                redirect(display);projects.remove(prior)
                if fault!='release-only':projects.append(handle(5 if fault=='reuse-key' else 7,old_file if fault=='wrong-new' else new_file))
                if fault=='extra-open':projects.append(handle(8,new_file))
                if fault=='lost-other':projects.remove(other)
                if fault=='changed-other':other.path=old_file
            self.ref.set_redirection=switch
            if fault=='saved-drift':
                save=self.adapter.project.save
                def drift():
                    save();other.path=old_file
                self.adapter.project.save=drift
            cat,_=self.adapter.catalog_reader(True)
            selected=next(r['identity'] for r in cat['entries'] if r['displayName']==self.installed.displayname)
            result=self.add_request('resolve_placeholder',installedIdentity=selected)
            if fault=='none':
                self.assertEqual(result['status'],'succeeded',result)
                self.assertEqual(self.evidence['save-read-second.json']['state'],self.evidence['after.json']['state'])
                repeat=self.add_request('resolve_placeholder',installedIdentity=selected)
                self.assertTrue(repeat['data']['noOp'],repeat)
            else:
                self.assertEqual(result['status'],'unknown',(fault,result))
                self.assertIsNotNone(self.session.poison)
            self.assertEqual((self.writes,self.saves),(1,int(fault in ('none','saved-drift'))),fault)

    def test_resolve_placeholder_rejects_other_state_and_partial_setter(self):
        for fault in ('partial','default','other','source','effective','wrong-handle'):
            self.setUp();self.setup_placeholder()
            other=Ref();other.id='2';other.name='#Other';other.namespace='OTHER'
            self.manager.references.append(other)
            redirect=self.ref.set_redirection
            def changed(display):
                redirect(display)
                if fault=='partial':raise RuntimeError('partial setter')
                if fault=='default':self.ref.default_resolution='changed'
                if fault=='other':other.default_resolution='changed'
                if fault=='source':self.app.children[0].textual_implementation.text='changed'
                if fault=='effective':self.ref.effective_resolution='other'
                if fault=='wrong-handle':
                    self.adapter.projects.all.append(type('Library',(),dict(handle=7,path=os.path.abspath('wrong.library'),primary=False,library=True))())
            self.ref.set_redirection=changed
            result=self.add_request('resolve_placeholder')
            self.assertEqual(result['status'],'unknown',(fault,result))
            self.assertTrue(result['data']['firstError']['dispatched'])
            self.assertEqual((self.writes,self.saves),(1,0))
            self.assertIsNotNone(self.session.poison)

    def test_resolve_placeholder_checks_after_final_permission_on_repeat(self):
        for fault in ('source','disk'):
            self.setUp();self.setup_placeholder()
            self.assertEqual(self.add_request('resolve_placeholder')['status'],'succeeded')
            checks=[]
            def permission(oid):
                checks.append(oid)
                if len(checks)==2:
                    if fault=='disk':self.disk='c'*64
                    else:self.app.children[0].textual_implementation.text='changed'
            self.adapter.method_permission=permission
            result=self.add_request('resolve_placeholder')
            self.assertEqual(result['status'],'conflict',result)
            self.assertIsNotNone(self.session.poison)
            self.assertNotEqual(self.evidence['library-after.json'],self.evidence['before.json'])
            self.assertEqual((self.writes,self.saves),(1,1))

    def test_direct_add_and_exact_noop(self):
        self.setup_add()
        old=Ref();old.namespace='OLD';old.placeholder_name=None
        self.manager.references=[old]
        first=self.add_request()
        self.assertEqual(first['status'],'succeeded',first)
        data=first['data']
        self.assertEqual((self.writes,self.saves,data['saveCalls']),(1,1,1))
        self.assertFalse(data['reopened'])
        self.assertEqual(data['addedReference']['rawFields']['namespace'],'MATH')
        self.assertEqual(data['before']['references'],data['after']['references'][:-1])
        self.assertIsNone(data['before']['references'][0]['rawFields']['placeholder_name'])
        self.assertEqual(self.evidence['save-read-first.json'],self.evidence['save-read-second.json'])
        again=self.add_request()
        self.assertEqual(again['status'],'succeeded',again)
        self.assertTrue(again['data']['noOp'])
        self.assertEqual((self.writes,self.saves,again['data']['saveCalls']),(1,1,0))
        self.assertEqual(self.evidence['library-after.json'],self.evidence['before.json'])
        self.assertNotIn('dispatch.json',self.evidence)
        # The existing batch contract matches the reference name case-insensitively
        # and checks all six fields of the underlying ManagedLib exactly.
        self.manager.references[-1].name=self.installed.displayname.upper()
        self.assertNotEqual(self.manager.references[-1].name,self.installed.displayname)
        same=self.add_request()
        self.assertEqual(same['status'],'succeeded',same)
        self.assertTrue(same['data']['noOp'])
        self.assertEqual((self.writes,self.saves),(1,1))

    def test_adding_library_may_open_only_the_selected_repository_file(self):
        for fault in ('none','wrong-file','multiple','primary','not-library','old-handle','source'):
            self.setUp()
            self.setup_add()
            path=os.path.abspath('selected.library')
            self.repo.get_file_path=lambda lib:path
            projects=self.adapter.projects
            old=type('Library',(),dict(handle=1,path=os.path.abspath('prior.library'),primary=False,library=True))()
            projects.all.append(old)
            original=self.manager.add_library
            def add(lib):
                original(lib)
                opened=type('Library',(),dict(handle=2,path=c.normalized_path(path),primary=False,library=True))()
                projects.all.append(opened)
                if fault=='wrong-file':opened.path=os.path.abspath('another-version.library')
                if fault=='multiple':projects.all.append(type('Library',(),dict(handle=3,path=path,primary=False,library=True))())
                if fault=='primary':opened.primary=True
                if fault=='not-library':opened.library=False
                if fault=='old-handle':old.path=os.path.abspath('replaced.library')
                if fault=='source':self.app.children[0].textual_implementation.text='changed'
            self.manager.add_library=add
            result=self.add_request()
            if fault=='none':
                self.assertEqual(result['status'],'succeeded',result)
                for name in ('after.json','save-read-first.json','save-read-second.json'):
                    self.assertEqual(self.evidence[name]['state']['openedProjects']['2']['path'],c.normalized_path(path))
                self.assertEqual(self.saves,1)
            else:
                self.assertEqual(result['status'],'unknown',result)
                self.assertEqual(self.saves,0)
            self.assertEqual(self.writes,1)

    def test_exact_reference_rejects_source_or_disk_change_in_last_catalog_read(self):
        for fault in ('source','disk'):
            self.setup_add()
            self.assertEqual(self.add_request()['status'],'succeeded')
            original=self.adapter.catalog_reader
            plan_reads=[]
            def capture(with_native=False):
                value=original(with_native)
                if with_native:
                    plan_reads.append(True)
                    if len(plan_reads)==2:
                        if fault=='source':self.app.children[0].textual_implementation.text='changed during catalog read'
                        else:self.disk='c'*64
                return value
            self.adapter.catalog_reader=capture
            result=self.add_request()
            self.assertEqual(len(plan_reads),2)
            self.assertEqual(result['status'],'conflict',result)
            self.assertFalse(result['data']['recoverableRejection'])
            self.assertIsNotNone(self.session.poison)
            before=self.evidence['before.json'];after=self.evidence['library-after.json']
            self.assertEqual(after,dict(state=self.adapter.snapshot(),diskHash=self.disk))
            self.assertEqual(before['state']==after['state'],fault=='disk')
            self.assertEqual(before['diskHash']==after['diskHash'],fault=='source')
            self.assertEqual((self.writes,self.saves,result['data']['saveCalls']),(1,1,0))
            for name in ('dispatch.json','no-op.json','save-call.json'):self.assertNotIn(name,self.evidence)

    def test_add_conflicts_precede_dispatch(self):
        self.setup_add()
        for changes in [dict(expectedNamespace='other'),dict(managerId=APP),dict(expectedCatalogVersion='0'*64),
                        dict(expectedDiskHash='1'*64),dict(expectedReferenceVersion='2'*64),dict(referenceCaptureHash='3'*64)]:
            result=self.add_request(**changes)
            self.assertEqual(result['status'],'conflict',result)
        ref=Ref();ref.namespace='old';ref.placeholder_name=self.installed.title
        self.manager.references=[ref]
        self.assertEqual(self.add_request()['status'],'conflict')
        ref.placeholder_name='another';ref.namespace='math'
        self.assertEqual(self.add_request()['status'],'conflict')
        ref.namespace='old';ref.is_managed=True;ref.is_placeholder=False;ref.managed_library=self.installed
        self.assertEqual(self.add_request()['status'],'conflict')
        ref.is_managed=False;ref.is_placeholder=True;ref.placeholder_name=None
        self.installed.title='None'
        self.assertEqual(self.add_request()['status'],'conflict')
        self.assertEqual((self.writes,self.saves),(0,0))

    def test_file_and_manager_permissions_precede_native_add(self):
        for blocked in ('file','first-manager-check','predispatch-manager-check'):
            self.setup_add()
            checks=[]
            def writable():
                if blocked=='file':raise c.Rejection('Project file is read-only')
            def permission(oid):
                self.assertEqual(oid,self.manager.guid)
                checks.append(oid)
                if len(checks)==(2 if blocked=='predispatch-manager-check' else 1):
                    raise c.Rejection('Permission denied')
            self.adapter.method_file_writable=writable
            self.adapter.method_permission=permission
            response=self.add_request()
            self.assertEqual(response['status'],'conflict',response)
            self.assertEqual(len(checks),{'file':0,'first-manager-check':1,'predispatch-manager-check':2}[blocked])
            self.assertNotIn('dispatch.json',self.evidence)
            self.assertEqual((self.writes,self.saves),(0,0))

    def test_partial_add_and_failed_save(self):
        for fault in ('partial','source','save','readback'):
            self.setup_add()
            add=self.manager.add_library
            def mutate(lib):
                add(lib)
                if fault=='partial':raise ValueError('public add returned partial state')
                if fault=='source':self.app.children[0].textual_implementation.text='unexpected change'
            self.manager.add_library=mutate
            save=self.adapter.project.save
            def persist():
                save()
                if fault=='save':raise IOError('save failed')
                if fault=='readback':self.manager.references[0].managed_library.version='changed after save'
            self.adapter.project.save=persist
            result=self.add_request()
            self.assertEqual(result['status'],'unknown',result)
            self.assertIsNotNone(self.session.poison)
            self.assertEqual(self.writes,1)
            self.assertEqual(self.saves,0 if fault in ('partial','source') else 1)

    def test_installed_catalog_reenumerates_the_native_repository(self):
        repo=Repository([Installed()])
        self.adapter.catalog_reader=lambda:reader.read_installed_inventory(repo,c.text_type)[0]
        first=self.catalog()
        self.assertEqual(first['status'],'succeeded',first)
        catalog=first['data']['catalogInventory']
        fields=['库😀, 1','厂商','库😀','1','','库😀.library']
        self.assertEqual(catalog['entries'][0]['identity'],c.digest(fields))
        self.assertEqual(catalog['entries'][0]['defaultNamespace'],'')
        self.assertTrue(catalog['enumerationComplete'])
        self.assertEqual(self.evidence['before.json'],self.evidence['catalog-after.json'])
        class MissingField(Installed):
            @property
            def version(self):raise ValueError('缺版本')
        repo.rows.append(MissingField())
        next_read=self.catalog(expectedVersion=catalog['catalogVersion'],offset=1)['data']
        changed=next_read['catalogInventory']
        self.assertNotEqual(changed['catalogVersion'],catalog['catalogVersion'])
        self.assertEqual(changed['failures'],[dict(stage='library-field',field='version',reason='缺版本')])
        self.assertEqual(changed['entries'][0]['version'],None)
        self.assertEqual(changed['entries'][0]['identity'],None)
        self.assertEqual(repo.calls,[False,False])
        self.assertEqual((next_read['saveCalls'],next_read['compileCalls'],next_read['memoryModified']),(0,0,False))
    def test_installed_catalog_rejects_project_change_during_read(self):
        def capture():
            self.app.children[0].textual_implementation.text='changed'
            return reader.read_installed_inventory(Repository([]),c.text_type)[0]
        self.adapter.catalog_reader=capture
        result=self.catalog()
        self.assertEqual(result['status'],'conflict',result)
        self.assertNotEqual(self.evidence['before.json'],self.evidence['catalog-after.json'])
        self.assertIsNotNone(self.session.poison)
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
