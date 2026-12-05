# -*- coding: utf-8 -*-
"""Resident product operations: public ST implementation reads/replace; confirmed changes save once and keep open.
Public identity/read primitives derived from the verified native experiment.
No fixed path, object name, comment, round count, input-code evaluation or worker dispatch.
"""
import os
import re
import json
import copy
import hashlib
import traceback
import math
import datetime
import sys
# IronPython exposes CLR members per module context. Establish that context
# before the first snapshot, rather than first enabling it during build support
# observation; otherwise unchanged scalar values acquire GetType mid-session.
if sys.platform == 'cli':
    import clr
try:
    text_type=unicode
    string_types=(basestring,)
    int_types=(int,long)
except NameError:
    text_type=str
    string_types=(str,)
    int_types=(int,)

ST='3b83b776-fb25-43b8-99f2-3c507c9143fc'
VAR_DECL='a9ed5b7e-75c5-4651-af16-d2c27e98cb94'
POU='6f9dac99-8de1-4efc-8465-68ac443b7d08'
FOLDER='738bea1e-99bb-4f04-90bb-a7a567e74e3a'
TASK_FIELDS=('kind_of_task','priority','interval','interval_unit','event_pou_guid','event','external_event','core_binding','parent_synchron_task')
class Conflict(ValueError):pass
class Rejection(Conflict):pass

def canonical(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf-8')

def digest(value):return hashlib.sha256(canonical(value)).hexdigest()

def resident_version(deps,disk):return digest(dict(dependencies=deps,diskHash=disk))

def file_hash(path):
    with open(path,'rb') as stream:return hashlib.sha256(stream.read()).hexdigest()

# Installed 1.9.1.6 BeforeCompile/LoadPlaceholderLibrary implementations.
# This is a narrow compiler effect, not a general system-library exemption.
COMPILER_LIBRARY_ARTIFACTS={
    'InoSymbolObject.plugin':'91e06b3aa1548a4076535cf68df3bb2f41c9445e7c196a553687c50b9d609c48',
    'InoLibManObject.plugin':'7fbdf3fd2728e19e737fa3b672da89d4ec9582efc3060ef896a5b44a62b111a6'}
IEC_COMPILER_REFERENCE=dict(is_redirected=False,explicit_redirection=None,is_managed=False,is_placeholder=True,
    name='#IecVarAccess',optional=False,qualified_only=False,effective_resolution='IecVarAccess, 3.5.11.0 (System)',
    resolution_info=u'库配置文件解析',default_resolution='IecVarAccess, 3.3.1.20 (System)',
    resolver_guid='b303f5ce-75ff-4668-a777-7da8debb449c',namespace='IecVarAccessLibrary',system_library=True,placeholder_name='IecVarAccess')

def compiler_library_support():
    """Read loaded assembly identity and file fingerprint; never load/call a plugin."""
    from System import AppDomain
    rows=[]
    for a in AppDomain.CurrentDomain.GetAssemblies():
        name=source_text(a.GetName().Name)
        if name in COMPILER_LIBRARY_ARTIFACTS:
            path=source_text(a.Location)
            rows.append(dict(name=name,version=source_text(a.GetName().Version.ToString()),path=path,sha256=file_hash(path)))
    return dict(scheme='resident-compiler-library-support-v1',assemblies=sorted(rows,key=lambda r:r['name']))

def checked_compiler_library_support(proof):
    if not isinstance(proof,dict) or set(proof)!=set(['scheme','assemblies']) or proof['scheme']!='resident-compiler-library-support-v1' or not isinstance(proof['assemblies'],list):raise ValueError('Compiler library support evidence missing')
    rows=proof['assemblies']
    if len(rows)!=2 or set(r.get('name') for r in rows)!=set(COMPILER_LIBRARY_ARTIFACTS):raise ValueError('Compiler library implementation coverage differs')
    for r in rows:
        if set(r)!=set(['name','version','path','sha256']) or r['version']!='1.9.1.6' or not isinstance(r['path'],string_types) or not r['path'] or r['sha256']!=COMPILER_LIBRARY_ARTIFACTS[r['name']]:raise ValueError('Unverified compiler library implementation')
    return digest(proof)

def guid(value):
    s=text_type(value)
    if not re.match(r'^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\Z',s) or s.lower()=='00000000-0000-0000-0000-000000000000':raise ValueError('Invalid native identity')
    return s.lower()

def source_text(value):
    if not isinstance(value,string_types):raise ValueError('Native source is not text')
    return text_type(value)

def scalar(value):
    """Preserve primitive kind and CLR type; never coalesce null with text None."""
    if value is None:return dict(kind='null',value=None)
    kind=type(value).__name__;native=None
    if hasattr(value,'GetType'):
        t=value.GetType();native=text_type(t.FullName)
        if t.IsEnum:return dict(kind='enum',pythonType=kind,nativeType=native,value=text_type(value))
        if native=='System.Guid':return dict(kind='guid',pythonType=kind,nativeType=native,value=text_type(value))
        if native=='System.TimeSpan':return dict(kind='timespan-ticks',pythonType=kind,nativeType=native,value=text_type(value.Ticks))
    if isinstance(value,bool):return dict(kind='bool',pythonType=kind,nativeType=native,value=bool(value))
    if isinstance(value,int_types):return dict(kind='integer',pythonType=kind,nativeType=native,value=text_type(value))
    if isinstance(value,float):
        if math.isnan(value) or math.isinf(value):raise ValueError('Nonfinite field')
        return dict(kind='float',pythonType=kind,nativeType=native,value=repr(value))
    if isinstance(value,string_types):return dict(kind='text',pythonType=kind,nativeType=native,value=source_text(value))
    raise ValueError('Unsupported readable scalar type: '+kind)

def normalized_path(path):return os.path.normcase(os.path.abspath(path))

def public_handle(value):
    handle=value.handle
    if isinstance(handle,bool) or not isinstance(handle,int_types) or handle<0:raise Conflict('Public project handle unavailable')
    return int(handle)

def same_public_identity(a,b):
    # IScriptTreeObject.handle is the native project handle, not a wrapper address.
    # ScriptObject identity additionally includes its GUID; no private member access.
    if a is None or b is None:return False
    if public_handle(a)!=public_handle(b):return False
    ag=getattr(a,'guid',None);bg=getattr(b,'guid',None)
    return (ag is None and bg is None) or (ag is not None and bg is not None and guid(ag)==guid(bg))

def project_view(project):
    if project is None:return None
    library=project.library;primary=project.primary
    if type(library) is not bool or type(primary) is not bool:raise ValueError('Native project classification is not Boolean')
    return dict(handle=public_handle(project),path=source_text(project.path),library=library,primary=primary)

def validate_owned_projects(proof,path,handle):
    if proof['readErrors']:raise Conflict('Public project ownership evidence incomplete')
    owned=proof['returned'];primary=proof['primary'];rows=proof['all']
    if owned is None or primary is None:raise Conflict('Owned or primary project unavailable')
    if owned['handle']!=handle or primary['handle']!=handle:raise Conflict('Primary native handle differs from owned project')
    if owned!=primary or normalized_path(owned['path'])!=normalized_path(path) or not owned['primary'] or owned['library']:raise Conflict('Primary project classification/path differs')
    handles=[row['handle'] for row in rows]
    if len(set(handles))!=len(handles):raise Conflict('Duplicate project handle in open list')
    selected=[row for row in rows if row['handle']==handle]
    if selected!=[owned]:raise Conflict('Owned project missing or differs in open list')
    # Public library=True means a referenced background library; no name/suffix inference.
    if any(row['primary'] or not row['library'] for row in rows if row['handle']!=handle):raise Conflict('Additional non-library or primary project; no takeover')
    return True

class NativeProjectAdapter(object):
    """Only public open/get_children/text getters/text.replace; no business helper auto-save."""
    def __init__(self,projects,path,same_reference,thread_id,observe_ownership=None,system=None,library_reader=None,catalog_reader=None,managed_reader=None,placeholder_complete=None,clear_reader=None):
        self.projects=projects;self.path=path;self.same_reference=same_reference
        self.thread_id=thread_id;self.thread=None;self.project=None;self.target=None;self.handle=None
        self.observe_ownership=observe_ownership;self.last_ownership=None;self.ownership_record=None
        self.attempts=dict(open=0,replace=0,read=0,build=0)
        self.system=system
        self.library_reader=library_reader
        self.catalog_reader=catalog_reader
        self.managed_reader=managed_reader
        self.placeholder_complete=placeholder_complete
        self.clear_reader=clear_reader

    def _owned(self):
        current=self.thread_id()
        if self.thread is None:self.thread=current
        if current!=self.thread:raise Conflict('Primary thread changed')
        if self.project is None:
            if self.projects.primary is not None or len(list(self.projects.all))!=0:raise Conflict('Unowned open project')
            self.attempts['open']+=1
            self.project=self.projects.open(self.path,primary=True)
            self.handle=public_handle(self.project)
        proof=dict(returned=None,primary=None,all=[],readErrors=[])
        native_errors=[]
        def read(label,fn):
            try:return fn()
            except Exception as error:
                proof['readErrors'].append(dict(field=label,type=type(error).__name__,message=text_type(error),traceback=traceback.format_exc()))
                native_errors.append(error)
                return None
        proof['returned']=read('returned',lambda:project_view(self.project))
        proof['primary']=read('primary',lambda:project_view(self.projects.primary))
        rows=read('all',lambda:list(self.projects.all))
        if rows is not None:
            for index,item in enumerate(rows):
                row=read('all[%d]'%index,lambda:project_view(item))
                if row is None:proof['readErrors'].append(dict(field='all[%d]'%index,message='Null/invalid project entry'))
                else:proof['all'].append(row)
        self.last_ownership=copy.deepcopy(proof)
        validation_error=None
        if not native_errors:
            try:validate_owned_projects(proof,self.path,self.handle)
            except Exception as error:validation_error=error
        try:
            if self.observe_ownership:self.ownership_record=self.observe_ownership(proof)
        except Exception as error:
            if native_errors or validation_error is not None:
                self.last_ownership['publicationError']=dict(type=type(error).__name__,message=text_type(error),traceback=traceback.format_exc())
                raise native_errors[0] if native_errors else validation_error
            raise
        if native_errors:raise native_errors[0]
        if validation_error is not None:raise validation_error

    def snapshot(self):
        self.attempts['read']+=1
        self._owned();nodes={};objects={};apps=[];order=[]
        def walk(parent,path,aid=None):
            for item in list(parent.get_children(False)):
                oid=guid(item.guid)
                if public_handle(item)!=self.handle:raise ValueError('Object belongs to another native project handle')
                if oid in nodes:raise ValueError('Duplicate object identity')
                name=source_text(item.get_name());here=path+[name]
                app=oid if bool(getattr(item,'is_application',False)) else aid
                row=dict(objectId=oid,path=here,parentId=guid(parent.guid) if parent is not self.project else None,
                         nativeTypeId=guid(item.type),applicationId=app)
                if bool(getattr(item,'is_application',False)):apps.append(oid)
                row['declaration']=source_text(item.textual_declaration.text) if item.has_textual_declaration else None
                row['implementation']=source_text(item.textual_implementation.text) if item.has_textual_implementation else None
                row['embeddedObjectTypes']=[guid(t) for t in item.embedded_object_types] if item.has_textual_implementation else []
                if row['nativeTypeId']==FOLDER or getattr(item,'is_folder',False):row['isFolder']=item.is_folder is True
                if bool(getattr(item,'is_task',False)):
                    row['taskFields']=dict((key,scalar(getattr(item,key))) for key in TASK_FIELDS)
                    row['watchdog']=dict((key,scalar(getattr(item.watchdog,key))) for key in ('enabled','time','time_unit','sensitivity'))
                    calls=item.pous;out=[]
                    for i in range(len(calls)):
                        call=calls[i]
                        if not isinstance(call,(tuple,list)) or len(call)!=2 or not all(isinstance(x,string_types) for x in call) or not call[0]:raise ValueError('Incomplete native task call')
                        out.append([source_text(x) for x in call])
                    row['calls']=out
                if row['nativeTypeId']=='adb5cb65-8e1d-4a00-b70a-375ea27582f3':
                    if item.is_libman is not True:raise ValueError('Native library manager unavailable')
                    refs=[]
                    for ref in item.references:
                        if len(refs)>=2000:raise ValueError('Library coverage exceeds resident bound')
                        fields={}
                        for key in ('id','name','namespace'):
                            value=getattr(ref,key);fields[key]=None if value is None else text_type(value)
                        for key in ('is_placeholder','is_managed','system_library','optional','qualified_only'):
                            value=getattr(ref,key)
                            if value is not None and type(value) is not bool:raise ValueError('Incomplete native library flag')
                            fields[key]=value
                        if fields['is_placeholder'] is True:
                            for key in ('placeholder_name','default_resolution','effective_resolution','resolution_info','resolver_guid'):
                                value=getattr(ref,key);fields[key]=None if value is None else text_type(value)
                            fields['is_redirected']=ref.is_redirected
                            if type(fields['is_redirected']) is not bool:raise ValueError('Incomplete redirection flag')
                            value=ref.get_redirection();fields['explicit_redirection']=None if value is None else text_type(value)
                        refs.append(fields)
                    row['directLibraries']=refs
                if len(nodes)>=10000:raise ValueError('Tree coverage exceeds resident bound')
                nodes[oid]=row;objects[oid]=item;order.append(oid);walk(item,here,app)
        walk(self.project,[])
        opened=dict((str(row['handle']),copy.deepcopy(row)) for row in self.last_ownership['all'])
        self.objects=objects;self.node_order=order
        return dict(projectPath=source_text(self.project.path),projectHandle=self.handle,openedProjects=opened,applications=apps,nodes=nodes,thread=self.thread)

    def saved_snapshot(self):
        self._owned()
        first=self.project.dirty
        state=self.snapshot()
        last=self.project.dirty
        if type(first) is not bool or type(last) is not bool:raise ValueError('Native dirty evidence missing or not boolean')
        return dict(state=state,dirtyBefore=first,dirtyAfter=last)

    def libraries(self,state,args,disk):
        aid=args['applicationId']
        rows=[(self.objects[oid],state['nodes'][oid]['path'],aid) for oid in self.node_order
              if state['nodes'][oid]['applicationId']==aid and state['nodes'][oid]['nativeTypeId']=='adb5cb65-8e1d-4a00-b70a-375ea27582f3']
        inventory=self.library_reader(state['projectPath'],args,state['nodes'][aid]['path'],rows,[],text_type)
        inventory['diskHash']=disk
        return inventory

    def library_references(self,state,args,disk,row,resolving):
        inventory=self.libraries(state,args,disk)
        managers=inventory['managers']
        if len(managers)!=1 or managers[0]['managerId']!=args['managerId']:
            raise Rejection('Expected the unique native library manager of this Application')
        if resolving:
            if not self.placeholder_complete(inventory):raise Rejection('Incomplete placeholder inventory')
            return dict(inventory=inventory)
        manager=self.objects[args['managerId']]
        return dict(inventory=inventory,managed=self.managed_reader(manager,inventory,row))

    def clear_evidence(self,state,args,disk,redirected):
        nodes=state['nodes'];aid=args['applicationId'];mid=args['managerId']
        manager=self.objects[mid];app=nodes[aid];logic=nodes.get(app['parentId'])
        device=nodes.get(logic['parentId']) if logic else None
        if (aid not in state['applications'] or nodes[mid]['parentId']!=aid or not device or device['nativeTypeId']!=DEVICE_TYPE or
            logic['path']!=device['path']+['Plc Logic'] or app['path'][:-1]!=logic['path'] or
            not self.objects[device['objectId']].is_device or not manager.is_libman or
            sum(1 for n in nodes.values() if n['nativeTypeId']==DEVICE_TYPE and n['path']==device['path'])!=1):
            raise Rejection('Clear requires the Application root manager of the AM610')
        ident=self.objects[device['objectId']].get_device_identification()
        controller=dict(type=int(ident.type),id=text_type(ident.id),version=text_type(ident.version))
        version=self.task_replace_ide_version()
        if version!='1.9.1.6' or controller!=dict(type=4102,id='10f4 0002',version='3.5.11.11'):
            raise Rejection('Unsupported IDE or AM610 description for clear')
        inventory=self.libraries(state,args,disk)
        target,resolution,ref=self.clear_reader(manager,inventory,args,redirected,text_type,Rejection)
        return dict(inventory=inventory,target=target,resolution=resolution,
                    context=dict(ideVersion=version,controller=controller,deviceId=device['objectId'])),ref

    def native_placeholder(self,args):
        self._owned()
        refs=[r for r in self.objects[args['managerId']].references if text_type(r.id)==args['placeholderReferenceId']]
        if len(refs)!=1 or not refs[0].is_placeholder or refs[0].is_managed or refs[0].system_library:
            raise Rejection('Expected one native application-owned placeholder')
        return refs[0]

    def add_library(self,oid,library):
        self._owned()
        self.objects[oid].add_library(library)

    def structure(self,state,args,disk):
        rows=[];indices={};cap=args['maxNodes'];failures=[]
        kinds={POU:'pou','ffbfa93a-b94d-45fc-a329-229860183b1d':'gvl','2db5746d-d284-4425-9f7f-2663a34b0ebc':'dut',
               '413e2a7d-adb1-4d2c-be29-6ae6e4fab820':'program-call',FOLDER:'folder'}
        for oid in self.node_order[:cap]:
            n=state['nodes'][oid];pid=n['parentId'];kind=kinds.get(n['nativeTypeId'],'unknown')
            basis='unconfirmed' if kind=='unknown' else 'native-type-id'
            issues=[]
            try:device=bool(self.objects[oid].is_device)
            except Exception as error:
                device=None;issues.append(dict(field='isDevice',reason=text_type(error)))
            if oid in state['applications']:kind='application';basis='native-is_application'
            if 'taskFields' in n:kind='task';basis='native-is_task'
            if device:kind='device';basis='native-is_device'
            indices[oid]=len(rows)
            rows.append(dict(index=len(rows),parentIndex=indices[pid] if pid is not None else None,
                objectId=oid,parentId=pid,nativeTypeId=n['nativeTypeId'],name=n['path'][-1],path=n['path'],pathComplete=True,
                kind=kind,typeBasis=basis,isDevice=device,childrenRead=True,unavailableFields=issues))
            if len(n['path'])>128:
                failures.append(dict(path=n['path'],stage='depth-limit',reason='Native tree depth exceeds 128'))
                break
        truncated=bool(failures) or len(rows)<len(self.node_order)
        if truncated:
            parent=rows[-1]['objectId'] if failures else state['nodes'][self.node_order[cap]]['parentId']
            while parent is not None:
                rows[indices[parent]]['childrenRead']=False
                parent=state['nodes'][parent]['parentId']
        complete=not truncated and not any(n['unavailableFields'] for n in rows)
        versions={};version_failures=[]
        if complete:
            for aid in state['applications']:
                try:versions[aid]=organization_view(state,args['projectId'],aid)['version']
                except Rejection as error:
                    version_failures.append(dict(applicationId=aid,path=state['nodes'][aid]['path'],stage='organization-version-read',reason=text_type(error)))
        result=dict(projectId=args['projectId'],projectPath=state['projectPath'],diskHash=disk,nodes=rows,
            identityLimitations='Native identities and page indices belong to this captured inventory.',
            scope=dict(description='Whole native project tree on the current handle',maxNodes=cap,capturedNodes=len(rows),
                       treeComplete=not truncated,coverageComplete=complete,truncated=truncated,enumerationFailures=failures),
            organizationVersions=versions,organizationScheme=ORGANIZATION_SCHEME)
        if version_failures:result['organizationFailures']=version_failures
        return result

    def create_folder(self,aid,name):
        self.objects[aid].create_folder(name)

    def set_task_field(self,oid,field,value):
        task=self.objects[oid]
        setattr(task,field,value)
        return text_type(getattr(task,field))

    def task_factory_context(self,state,args):
        nodes=state['nodes'];aid=args['applicationId'];app_path=nodes[aid]['path']
        configs=[oid for oid,item in self.objects.items() if nodes[oid]['parentId']==aid and getattr(item,'is_task_configuration',False)]
        logic=nodes.get(nodes[aid]['parentId'])
        devices=[oid for oid,item in self.objects.items() if getattr(item,'is_device',False) and nodes[oid]['path']+['Plc Logic']==app_path[:-1]]
        if (configs!=[args['taskConfigurationId']] or len(devices)!=1 or nodes[devices[0]]['nativeTypeId']!=DEVICE_TYPE or
            not logic or logic['parentId']!=devices[0] or logic['path']!=app_path[:-1]):raise Rejection('Task configuration or controller ownership differs')
        ident=self.objects[devices[0]].get_device_identification()
        controller=dict(type=int(ident.type),id=text_type(ident.id),version=text_type(ident.version))
        if controller!=dict(type=4102,id='10f4 0002',version='3.5.11.11'):raise Rejection('Expected supported AM610 controller')
        config=self.objects[configs[0]]
        context=dict(controller=controller,deviceId=devices[0],configurationId=configs[0])
        if 'taskId' in args:
            task=self.objects[args['taskId']]
            method='replace' if 'oldProgramId' in args else 'add'
            if (not task.is_task or guid(task.parent.guid)!=configs[0] or
                not callable(getattr(task.pous,method,None))):raise Rejection('Native task call collection unavailable')
            if method=='replace':
                context['ideVersion']=self.task_replace_ide_version()
                if context['ideVersion']!='1.9.1.6':raise Rejection('Task call replacement requires InoProShop 1.9.1.6')
        elif not callable(getattr(config,'create_task',None)):raise Rejection('Native task factory unavailable')
        return context

    def task_replace_ide_version(self):
        from System.Diagnostics import Process
        return text_type(Process.GetCurrentProcess().MainModule.FileVersionInfo.FileVersion)

    def create_task(self,config_id,name):
        task=self.objects[config_id].create_task(name)
        if public_handle(task)!=self.handle or not task.is_task or guid(task.parent.guid)!=config_id or task.get_name()!=name or len(task.pous)!=0:
            raise ValueError('Factory did not return a new empty task on the selected configuration')
        return guid(task.guid)

    def initialize_task(self,oid,cyclic_id,interval):
        task=self.objects[oid]
        task.kind_of_task=self.objects[cyclic_id].kind_of_task
        task.interval='t#%dms'%interval

    def append_task_call(self,oid,name):
        self.objects[oid].pous.add(name,'')

    def replace_task_call(self,oid,index,name,comment):
        self.objects[oid].pous.replace(index,name,comment)

    def move_object(self,oid,parent_id):
        self.objects[oid].move(self.objects[parent_id],-1)

    def save_current(self):
        if self.project is None:raise Conflict('Save requires the already owned project')
        self._owned()
        self.project.save()

    def create_root_pou(self,aid,args):
        from scriptengine import PouType,ImplementationLanguages
        self._owned()
        kind={'program':PouType.Program,'function_block':PouType.FunctionBlock,'function':PouType.Function}[args['pouType']]
        parent=self.objects[aid]
        if args['pouType']=='function':
            item=parent.create_pou(args['name'],kind,ImplementationLanguages.st,args['returnType'])
        else:
            item=parent.create_pou(args['name'],kind,ImplementationLanguages.st)
        return guid(item.guid)

    def create_root_declaration(self,aid,args):
        self._owned()
        parent=self.objects[aid]
        kind=args['objectType']
        if kind=='gvl':return guid(parent.create_gvl(args['name']).guid)
        from scriptengine import DutType
        native_kind={'structure':DutType.Structure,'enum':DutType.Enumeration,'array':DutType.Alias}[kind]
        base='ARRAY [%d..%d] OF DINT' % array_bounds(args['name'],args['declaration']) if kind=='array' else ''
        return guid(parent.create_dut(args['name'],native_kind,base).guid)

    def method_file_writable(self):
        from System import UnauthorizedAccessException
        from System.IO import File,FileAttributes,FileStream,FileMode,FileAccess,FileShare,IOException
        self._owned()
        if int(File.GetAttributes(self.path)) & int(FileAttributes.ReadOnly):raise Rejection('Project file is read-only')
        try:FileStream(self.path,FileMode.Open,FileAccess.ReadWrite,FileShare.ReadWrite).Dispose()
        except (IOException,UnauthorizedAccessException) as error:raise Rejection('Project file is not writable: '+text_type(error))

    def method_permission(self,oid,creating=False):
        from scriptengine import ObjectPermissionKind
        self._owned()
        kinds=[ObjectPermissionKind.Modify]
        if creating:kinds.append(ObjectPermissionKind.AddRemoveChildren)
        for kind in kinds:
            if not self.project.user_management.get_object_permission(self.objects[oid],kind).check_permission(False):
                raise Rejection('Native Method object permission denied: '+text_type(kind))

    def create_property(self,parent_id,args):
        from scriptengine import ImplementationLanguages
        self._owned()
        return guid(self.objects[parent_id].create_property(args['name'],'DINT',ImplementationLanguages.st).guid)

    def remove_factory_set(self,oid):
        self._owned()
        self.objects[oid].remove()

    def create_method(self,parent_id,args):
        from scriptengine import ImplementationLanguages
        self._owned()
        ret='' if args['returnType']=='void' else args['returnType']
        return guid(self.objects[parent_id].create_method(args['name'],ret,ImplementationLanguages.st).guid)

    def replace_implementation(self,oid,value):
        self._owned()
        item=self.objects[oid]
        self.attempts['replace']+=1
        item.textual_implementation.replace(value)

    def replace_declaration(self,oid,value):
        self._owned()
        self.attempts['replace']+=1
        self.objects[oid].textual_declaration.replace(value)

    def build_context(self,state):
        """Additional public evidence, only for build. Never configure devices."""
        self._owned();children={};devices={}
        for key,parent in [(None,self.project)]+list(self.objects.items()):
            children[key or '$project']=[guid(x.guid) for x in parent.get_children(False)]
        for oid,item in self.objects.items():
            if not bool(getattr(item,'is_device',False)):continue
            ident=item.get_device_identification();ports=[]
            for port in item.connectors:
                ports.append(dict(id=int(port.connector_id),interface=source_text(port.interface),
                                  role=text_type(port.connector_role),hostPath=int(port.host_path)))
            devices[oid]=dict(identity=dict(type=text_type(ident.type),id=source_text(ident.id),version=source_text(ident.version)),connectors=ports)
        value=dict(scheme='resident-build-context-v1',children=children,devices=devices)
        validate_build_context(state,value)
        return value

    def build_library_support(self):
        self._owned()
        return compiler_library_support()

    def prepare_build(self,aid):
        self._owned()
        item=self.objects.get(aid)
        if item is None or not bool(getattr(item,'is_application',False)) or not callable(getattr(item,'build',None)) or self.system is None:
            raise Rejection('Public Application.build / diagnostics unavailable')

    def compile_application(self,aid,publish,gate):
        self.compile_progress=dict(applicationId=aid,cleared=[],invoked=False,returned=False,categories=[],diagnostics=[])
        self._owned();system=self.system;categories=list(system.get_message_categories())
        for category in categories:
            system.clear_messages(category);self.compile_progress['cleared'].append(text_type(category))
        publish('diagnostics-cleared.json',dict(categories=[text_type(x) for x in categories]))
        publish('build-call.json',dict(applicationId=aid))
        gate()
        self.compile_progress['invoked']=True
        self.attempts['build']+=1
        self.objects[aid].build()
        self.compile_progress['returned']=True
        publish('build-returned.json',dict(applicationId=aid))
        # Re-enumerate: compilation may add categories. Empty/failed coverage is not zero errors.
        categories=list(system.get_message_categories());rows=self.compile_progress['diagnostics'];groups=self.compile_progress['categories']
        if not categories:raise ValueError('No compiler message category coverage')
        for category in categories:
            key=text_type(category)
            if any(g['category']==key for g in groups):raise ValueError('Duplicate compiler category')
            count=0
            for msg in system.get_message_objects(category):
                severity=text_type(msg.severity).lower()
                if severity not in ('fatalerror','error','warning','information','text'):raise ValueError('Unknown compiler severity: '+severity)
                row=dict(severity=severity,text=source_text(msg.text),category=key)
                for name in ('prefix','number','line','column','object_name'):
                    if hasattr(msg,name):row[name]=scalar(getattr(msg,name))
                rows.append(row);count+=1
                if len(rows)>50000:raise ValueError('Compiler diagnostics exceeded bound')
            groups.append(dict(category=key,count=count,endObserved=True))
        result=dict(applicationId=aid,completed=True,diagnosticsComplete=True,diagnostics=rows,categories=groups)
        publish('compiler-result.json',result)
        return result


VERSION='resident-st-implementation-v1'

def dependencies(state):
    # All application subtrees, every textual/embedded object, task config/calls,
    # direct library references/resolution, and their full ancestors are retained.
    # Non-source device UI nodes outside Applications and referenced background
    # projects are observations only. Device parameters/I/O are outside this tool.
    nodes=state['nodes'];selected=set()
    for oid,row in nodes.items():
        if guid(row['objectId'])!=oid:raise Conflict('Identity directory differs')
        if row['applicationId'] is not None or row['declaration'] is not None or row['implementation'] is not None or row['embeddedObjectTypes'] or 'taskFields' in row or 'directLibraries' in row:selected.add(oid)
    for oid in list(selected):
        seen=set()
        while oid is not None:
            if oid not in nodes or oid in seen:raise Conflict('Dependency ancestry incomplete')
            seen.add(oid);selected.add(oid);oid=nodes[oid]['parentId']
    return dict(scheme=VERSION,projectPath=state['projectPath'],projectHandle=state['projectHandle'],thread=state['thread'],applications=state['applications'],nodes=dict((k,copy.deepcopy(nodes[k])) for k in selected))

def supported_st_parts(parts):
    # VarDeclObject is declaration metadata, not a second implementation language.
    # Keep the original list in evidence/versioning; only classify these known sets.
    return isinstance(parts,list) and (parts==[ST] or parts==[VAR_DECL,ST] or parts==[ST,VAR_DECL])

def struct_field_name(name):
    if not isinstance(name,string_types) or not re.match(r'^[A-Za-z_][A-Za-z0-9_]{0,62}\Z',name) or '__' in name:raise Rejection('Invalid field name')
    reserved=set(u"""ACTION END_ACTION PROGRAM END_PROGRAM FUNCTION END_FUNCTION FUNCTION_BLOCK END_FUNCTION_BLOCK
 METHOD PROPERTY GET SET INTERFACE NAMESPACE END_NAMESPACE EXTENDS IMPLEMENTS
 PUBLIC PRIVATE PROTECTED INTERNAL ABSTRACT FINAL OVERRIDE
 VAR END_VAR VAR_INPUT VAR_OUTPUT VAR_IN_OUT VAR_INOUT VAR_GLOBAL VAR_EXTERNAL VAR_ACCESS
 VAR_TEMP VAR_STAT VAR_INST VAR_CONFIG CONSTANT RETAIN PERSISTENT NON_RETAIN AT
 TYPE END_TYPE STRUCT END_STRUCT UNION END_UNION ARRAY OF ENUM
 IF THEN ELSIF ELSE END_IF CASE END_CASE FOR FROM TO BY DO END_FOR
 WHILE END_WHILE REPEAT UNTIL END_REPEAT EXIT CONTINUE RETURN WITH
 AND OR XOR NOT MOD DIV MUL AND_THEN OR_ELSE
 TRUE FALSE NULL THIS SUPER REF REFERENCE POINTER
 BOOL BYTE WORD DWORD LWORD SINT INT DINT LINT USINT UINT UDINT ULINT
 REAL LREAL T TIME LTIME DATE LDATE TIME_OF_DAY TOD LTOD DATE_AND_TIME DT LDT
 STRING WSTRING CHAR WCHAR BIT
 ANY ANY_BIT ANY_INT ANY_NUM ANY_REAL ANY_STRING ANY_DATE ANY_DERIVED
 ANY_ELEMENTARY ANY_MAGNITUDE ANY_SIGNED ANY_DURATION ANY_CHARS
 CHAR_TO TO_CHAR WCHAR_TO TO_WCHAR ATAN2 USING CLASS
 READ_ONLY READ_WRITE PARAMS""".split())
    operators=set(u"""ADD SUB MUL DIV MOD MOVE INDEXOF SIZEOF XSIZEOF
 AND OR XOR NOT AND_THEN OR_ELSE SHL SHR ROL ROR
 SEL MAX MIN LIMIT MUX GT LT LE GE EQ NE ADR BITADR CAL
 TRUNC TRUNC_INT ABS SQRT LN LOG EXP EXPT SIN ASIN COS ACOS TAN ATAN
 TEST_AND_SET INI""".split())
    types=set(u"""BIT BOOL BYTE WORD DWORD LWORD SINT INT DINT LINT USINT UINT UDINT ULINT
 REAL LREAL TIME LTIME DATE LDATE TOD LTOD DT LDT STRING WSTRING""".split())
    upper=name.upper()
    conversion=(upper.startswith('TO_') and upper[3:] in types.union(['DATE_AND_TIME','TIME_OF_DAY'])) or any(upper.startswith(t+'_TO_') and upper[len(t)+4:] in types for t in types)
    if upper in reserved or upper in operators or conversion:raise Rejection('Reserved field name')


STRUCT='2db5746d-d284-4425-9f7f-2663a34b0ebc'
def struct_code(source):
    # Preserve offsets/newlines when masking comments. Strings/attributes are not scalar fields.
    chars=list(source);i=0
    while i<len(source):
        start=i;pair=source[i:i+2]
        if pair=='//':
            i+=2
            while i<len(source) and source[i]!='\n':i+=1
        elif pair=='(*':
            i+=2;depth=1
            while i<len(source) and depth:
                part=source[i:i+2]
                if part=='(*':depth+=1;i+=2
                elif part=='*)':depth-=1;i+=2
                else:i+=1
            if depth:raise Rejection('Unclosed structure comment')
        elif pair=='*)':raise Rejection('Unmatched structure comment')
        else:i+=1;continue
        for j in range(start,i):
            if chars[j]!='\n':chars[j]=' '
    return u''.join(chars)

def valid_scalar_literal(typ,value):
    if typ=='BOOL':return value.upper() in ('TRUE','FALSE')
    if typ=='DINT':return bool(re.match(r'(?:0|[1-9][0-9]*|-[1-9][0-9]*)\Z',value)) and -2147483648<=int(value)<=2147483647
    lit=re.match(r'T#(0|[1-9][0-9]*)(ms|s)\Z',value,re.I)
    return typ=='TIME' and lit is not None and int(lit.group(1))*(1000 if lit.group(2).lower()=='s' else 1)<=60000

def struct_fields(raw,name):
    source=source_text(raw).replace('\r\n','\n').replace('\r','\n');code=struct_code(source)
    match=re.match(r'\s*TYPE\s+'+re.escape(name)+r'\s*:\s*STRUCT\s+(.+?)\s*END_STRUCT\s+END_TYPE\s*\Z',code,re.I|re.S)
    if not match:raise Rejection('Complete nonempty ordinary STRUCT required')
    rows=match.group(1).split(';');types={};first=None;offset=match.start(1)
    if rows[-1].strip() or len(rows)<2:raise Rejection('Missing field delimiter')
    for row in rows[:-1]:
        field=re.match(r'\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(BOOL|DINT|TIME)\s*(?::=\s*(.+?))?\s*\Z',row,re.I|re.S)
        if not field or field.group(1).lower() in types:raise Rejection('Duplicate or unsupported existing field')
        struct_field_name(field.group(1));types[field.group(1).lower()]=field.group(2).upper()
        if first is None:first=offset+field.start(1)
        offset+=len(row)+1
        value=field.group(3);typ=field.group(2).upper()
        if value is not None and not valid_scalar_literal(typ,value):raise Rejection('Unsupported existing scalar initializer')
    return source,code,types,first

def plan_struct_field(obj,args):
    if obj['objectType']!='structure' or args.get('action')!='add-struct-field' or args.get('type') not in ('BOOL','DINT','TIME') or any(k in args for k in ('initializer','section','expectedOldInitializer','expectedOldType','memberName','typeObjectId','expectedTypeHash','declaration','implementation')):raise Rejection('Only uninitialized scalar field addition supported')
    name=args['name'];struct_field_name(name)
    raw=obj['declaration'];source,code,types,first=struct_fields(raw,obj['path'][-1])
    if name.lower() in types or name.lower()==obj['path'][-1].lower():raise Rejection('Field already exists or conflicts with DUT name')
    close=re.search(r'\bEND_STRUCT\s+END_TYPE\s*\Z',code,re.I).start()
    line=source.rfind('\n',0,close)+1;own_line=bool(re.match(r'^[ \t]*\Z',source[line:close]))
    at=line if own_line else close
    first_line=source.rfind('\n',0,first)+1;indent=source[first_line:first]
    if not re.match(r'^[ \t]*\Z',indent):indent=u'    '
    added=(indent+name+u' : '+args['type']+u';\n') if own_line else (u' '+name+u' : '+args['type']+u'; ')
    # .NET offsets are UTF-16; raw surroundings remain exact, including CRLF and comments.
    prefix=source[:at];index=0;consumed=0
    while consumed<len(prefix):
        index+=2 if raw[index:index+2]==u'\r\n' else 1;consumed+=1
    if raw[:index].replace('\r\n','\n').replace('\r','\n')!=prefix:raise Rejection('Raw insertion boundary changed')
    endings=re.findall(r'\r\n|\r|\n',raw[:index]);newline=endings[-1] if endings else u'\n'
    offset=len(prefix.encode('utf-16-le'))//2
    return raw[:index]+added.replace(u'\n',newline)+raw[index:],dict(startOffset=offset,endOffset=offset,text=added)

def pou_header(declaration):
    source=re.sub(r'\(\*.*?\*\)',' ',declaration,flags=re.S)
    source=re.sub(r'//[^\r\n]*',' ',source)
    return re.match(r'\s*(PROGRAM|FUNCTION_BLOCK|FUNCTION)\s+([A-Za-z_][A-Za-z0-9_]*)\b',source,re.I),source

def matches_pou(args,declaration):
    header,source=pou_header(declaration)
    if not header or header.group(1).lower()!=args['pouType'] or header.group(2).lower()!=args['name'].lower():return False
    if args['pouType']!='function':return 'returnType' not in args
    result=re.match(r'\s*:\s*([^\r\n]+)',source[header.end():])
    return args.get('returnType') in ('DINT','BOOL','INT','REAL','TIME') and result and result.group(1).strip().upper()==args['returnType']

# Same declaration guards as the pinned standalone batch worker.
def declaration_code(source):
    # Ordered masking, mirrored in contracts.ts. Quotes in comments are inert;
    # strings hide comment markers, but remain opaque tokens, never whitespace.
    # Balanced nested blocks accepted; unclosed tokens/stray block ends rejected.
    out=[];i=0
    while i<len(source):
        pair=source[i:i+2];char=source[i]
        if pair=='//':
            i+=2
            while i<len(source) and source[i] not in '\r\n':i+=1
            out.append(' ')
        elif pair=='(*':
            depth=1;i+=2
            while i<len(source) and depth:
                nested=source[i:i+2]
                if nested=='(*':depth+=1;i+=2
                elif nested=='*)':depth-=1;i+=2
                else:i+=1
            if depth:return None
            out.append(' ')
        elif pair=='*)':return None
        elif char in "'\"":
            quote=char;closed=False;i+=1
            while i<len(source):
                if source[i]=='$':
                    if i+1>=len(source):return None
                    i+=2
                elif source[i]==quote:
                    if source[i+1:i+2]==quote:i+=2
                    else:i+=1;closed=True;break
                else:i+=1
            if not closed:return None
            out.append(quote+'literal'+quote)
        else:out.append(char);i+=1
    return ''.join(out)

def array_bounds(name,declaration):
    source=declaration_code(declaration)
    if source is None:return None
    source=source.strip()
    match=re.match(r"^TYPE\s+([A-Za-z_][A-Za-z0-9_]{0,62})\s*:\s*ARRAY\s*\[\s*([+-]?[0-9]+)\s*\.\.\s*([+-]?[0-9]+)\s*\]\s+OF\s+DINT\s*;\s*END_TYPE\s*$",source,re.I)
    if not match or match.group(1).lower()!=name.lower():return None
    low,high=int(match.group(2)),int(match.group(3))
    return (low,high) if 0<=low<=high<=255 and high-low+1<=256 else None

def declaration_matches(kind, name, declaration, writing=False):
    source = declaration_code(declaration)
    if source is None:return False
    if (kind=="array" or kind=="enum" and writing) and re.search(r"[{}]",source):return False
    source = re.sub(r"\{[^{}]*\}", " ", source).strip()
    if kind=="gvl":
        return bool(re.match(r"^VAR_GLOBAL\b[\s\S]*\bEND_VAR\s*$",source,re.I) and not re.search(r"\b(TYPE|END_TYPE|STRUCT|END_STRUCT|UNION|END_UNION|PROGRAM|FUNCTION_BLOCK|FUNCTION)\b",source,re.I))
    if kind=="array":return array_bounds(name,declaration) is not None
    if kind=="enum":
        match=re.match(r"^TYPE\s+([A-Za-z_][A-Za-z0-9_]{0,62})\s*:\s*\(([\s\S]*)\)\s*;\s*END_TYPE\s*$",source,re.I)
        if not match or match.group(1).lower()!=name.lower():return False
        names,values=set(),set()
        for part in match.group(2).split(','):
            member=re.match(r"^\s*([A-Za-z_][A-Za-z0-9_]{0,62})\s*:=\s*([+-]?[0-9]+)\s*$",part)
            if not member:return False
            value=int(member.group(2));key=member.group(1).lower()
            if not -32768<=value<=32767 or key in names or value in values:return False
            names.add(key);values.add(value)
        return bool(names)
    match = re.match(r"^TYPE\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*STRUCT\b[\s\S]*\bEND_STRUCT\s*END_TYPE\s*$",source,re.I)
    return bool(kind=="structure" and match and match.group(1).lower()==name.lower() and not re.search(r"\b(UNION|END_UNION|EXTENDS|VAR_GLOBAL)\b",source,re.I) and len(re.findall(r"\bSTRUCT\b",source,re.I))==1)

def method_header(declaration,explicit=False):
    code=declaration_code(declaration)
    if code is None:return None
    m=re.match(r'^\s*METHOD\s+(?:(PUBLIC)\s+)?([A-Za-z_][A-Za-z0-9_]{0,62})\s*(?::\s*(DINT)\b)?\s*([\s\S]*)$',code,re.I)
    if not m or explicit and not m.group(1) or m.group(2).upper() in ('PUBLIC','PRIVATE','PROTECTED','INTERNAL','FINAL','ABSTRACT','OVERRIDE'):return None
    if not re.match(r'^(?:\s*VAR(?:_INPUT|_OUTPUT|_IN_OUT)?\b(?:(?!\b(?:VAR|VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_TEMP|VAR_EXTERNAL|VAR_ACCESS|VAR_CONFIG|VAR_STAT|VAR_INST|METHOD|PROPERTY|FUNCTION_BLOCK|FUNCTION|PROGRAM|END_VAR)\b)[\s\S])*\bEND_VAR\b\s*)*$',m.group(4),re.I):return None
    return {'name':m.group(2),'access':'PUBLIC','returnType':'DINT' if m.group(3) else 'void'}

def method_matches(name,declaration,return_type,access):
    h=method_header(declaration,True)
    return bool(h and h['name'].lower()==name.lower() and h['returnType']==return_type and h['access']==access)

def method_parent_declaration(declaration):
    code=declaration_code(declaration)
    return bool(code is not None and re.match(r'^\s*FUNCTION_BLOCK\s+[A-Za-z_][A-Za-z0-9_]*\s*(?=VAR(?:_INPUT|_OUTPUT|_IN_OUT)?\b|$)',code,re.I))

METHOD='f8a58466-d7f6-439f-bbb8-d4600e41d099'

def method_parent(state,oid,aid,allow_folder=False):
    obj=object_data(state,oid,aid,read_children=True,allow_folder=allow_folder)
    if obj['objectType']!='function_block' or not method_parent_declaration(obj['declaration']):
        raise Rejection('Method requires a plain ST FUNCTION_BLOCK')
    return obj

def method_data(state,oid,aid,explicit=True):
    row=state['nodes'].get(oid)
    if (not row or row['nativeTypeId']!=METHOD or row['applicationId']!=aid or not supported_st_parts(row['embeddedObjectTypes'])
        or not isinstance(row['declaration'],string_types) or not isinstance(row['implementation'],string_types)
        or any(n['parentId']==oid for n in state['nodes'].values())):
        raise Rejection('Expected a native leaf ST Method')
    parent=method_parent(state,row['parentId'],aid,allow_folder=explicit)
    header=method_header(row['declaration'],explicit)
    siblings=[n for n in state['nodes'].values() if n['parentId']==row['parentId'] and n['path'][-1].lower()==row['path'][-1].lower()]
    if (not header or header['name'].lower()!=row['path'][-1].lower() or row['path'][:-1]!=parent['path'] or len(siblings)!=1):
        raise Rejection('Method header, path or sibling name differs')
    return dict(objectId=oid,applicationId=aid,path=row['path'],parentId=row['parentId'],parentPath=parent['path'],nativeTypeId=METHOD,
                embeddedObjectTypes=row['embeddedObjectTypes'],language='ST',objectType='method',hasImplementation=True,
                declaration=row['declaration'],implementation=row['implementation'],contentHash=digest([normalize_source(row['declaration']),normalize_source(row['implementation'])]),
                access=header['access'],methodReturnType=header['returnType'],methodMetadataSource='native-method-type-parent-and-declaration-header')

def property_header(declaration,explicit=False):
    code=declaration_code(declaration)
    if code is None:return None
    m=re.match(r'^\s*PROPERTY\s+(?:(PUBLIC)\s+)?([A-Za-z_][A-Za-z0-9_]{0,62})\s*:\s*DINT\s*$',code,re.I)
    if not m or explicit and not m.group(1) or m.group(2).upper() in ('PUBLIC','PRIVATE','PROTECTED','INTERNAL','FINAL','ABSTRACT','OVERRIDE'):return None
    return {'name':m.group(2),'access':'PUBLIC','type':'DINT'}

def getter_declaration_matches(declaration):
    code=declaration_code(declaration)
    return bool(code is not None and re.match(r'^(?:\s*VAR\b(?:(?!\b(?:VAR|VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_TEMP|VAR_EXTERNAL|VAR_ACCESS|VAR_CONFIG|VAR_STAT|VAR_INST|METHOD|PROPERTY|FUNCTION_BLOCK|FUNCTION|PROGRAM|END_VAR)\b)[\s\S])*\bEND_VAR\b\s*)*$',code,re.I))

PROPERTY='5a3b8626-d3e9-4f37-98b5-66420063d91e'
ACCESSOR='792f2eb6-721e-4e64-ba20-bc98351056db'

def property_tree(state,pid,aid,factory=False):
    nodes=state['nodes'];p=nodes.get(pid)
    if not p or not isinstance(p['declaration'],string_types):raise Rejection('Property declaration missing')
    parent=method_parent(state,p['parentId'],aid,allow_folder=not factory)
    h=property_header(p['declaration'],not factory)
    if (p['nativeTypeId']!=PROPERTY or p['applicationId']!=aid or p['implementation'] is not None or p['embeddedObjectTypes']!=[]
        or not h or p['path'][:-1]!=parent['path'] or h['name'].lower()!=p['path'][-1].lower()
        or sum(n['parentId']==p['parentId'] and n['path'][-1].lower()==p['path'][-1].lower() for n in nodes.values())!=1):
        raise Rejection('Property identity, parent path or PUBLIC DINT header differs')
    children=sorted((n for n in nodes.values() if n['parentId']==pid),key=lambda n:n['objectId'])
    roles=sorted(n['path'][-1] for n in children)
    if roles not in (['Get'],['Get','Set']):raise Rejection('Expected Get or Get and Set on a native Property')
    rows=[]
    for child in children:
        if (child['applicationId']!=aid or child['nativeTypeId']!=ACCESSOR or child['path'][:-1]!=p['path']
            or not supported_st_parts(child['embeddedObjectTypes']) or not isinstance(child['implementation'],string_types)
            or not isinstance(child['declaration'],string_types) or not getter_declaration_matches(child['declaration']) or any(n['parentId']==child['objectId'] for n in nodes.values())):
            raise Rejection('Accessor native ST, path or source differs')
        if factory and (normalize_source(child['declaration'])!='VAR\nEND_VAR\n' or child['implementation']!=''):
            raise Rejection('Factory accessor is not empty default text')
        rows.append(dict(objectId=child['objectId'],parentId=pid,nativeTypeId=ACCESSOR,name=child['path'][-1],hasDeclaration=True,
                         hasImplementation=True,embeddedObjectTypes=sorted(child['embeddedObjectTypes']),childIds=[]))
    return dict(propertyId=pid,scheme='fb-property-accessors-v1' if len(rows)==1 else 'fb-property-accessors-v2',readOnly=len(rows)==1,accessors=rows)

def property_data(state,oid,aid):
    r=state['nodes'].get(oid)
    if not r or r['nativeTypeId'] not in (PROPERTY,ACCESSOR):raise Rejection('Expected a native Property or accessor')
    is_prop=r['nativeTypeId']==PROPERTY
    pid=oid if is_prop else r['parentId'];structure=property_tree(state,pid,aid);p=state['nodes'][pid]
    role=next((x['name'] for x in structure['accessors'] if x['objectId']==oid),None)
    if not is_prop and role is None:raise Rejection('Accessor is outside the verified Property')
    impl='' if is_prop else r['implementation']
    return dict(objectId=oid,applicationId=aid,path=r['path'],nativeTypeId=r['nativeTypeId'],embeddedObjectTypes=r['embeddedObjectTypes'],
                language='ST',objectType='property' if is_prop else 'property_get' if role=='Get' else 'property_set',hasImplementation=not is_prop,declaration=r['declaration'],
                implementation=impl,contentHash=digest([normalize_source(r['declaration']),normalize_source(impl)]),parentId=r['parentId'],
                parentPath=r['path'][:-1],fbId=p['parentId'],propertyId=pid,propertyPath=p['path'],propertyName=p['path'][-1],propertyType='DINT',
                access='PUBLIC',readOnly=structure['readOnly'],accessorVersion=digest(structure),accessorStructure=structure,propertyContentHash=digest([normalize_source(p['declaration']),'']),
                propertyMetadataSource='native-property-accessor-tree-and-declaration')

def readable_object(state,oid,aid):
    row=state['nodes'].get(oid)
    if row is not None and row['nativeTypeId'] in (PROPERTY,ACCESSOR):return property_data(state,oid,aid)
    if row is not None and row['nativeTypeId']==METHOD:return method_data(state,oid,aid)
    return object_data(state,oid,aid,read_children=True,allow_folder=True)

def movable_pou(state,oid,aid):
    obj=object_data(state,oid,aid,read_children=True,allow_folder=True)
    if not obj['hasImplementation']:raise Rejection('Expected a native ST POU')
    header,source=pou_header(obj['declaration'])
    if header.group(1).lower()=='function' and not re.match(r'\s*:\s*([^\r\n]+)',source[header.end():]):raise Rejection('Native FUNCTION return type missing')
    for child in state['nodes'].values():
        if child['parentId']!=oid:continue
        if child['nativeTypeId']==METHOD:method_data(state,child['objectId'],aid)
        elif child['nativeTypeId']==PROPERTY:property_tree(state,child['objectId'],aid)
        else:raise Rejection('Unsupported child of the POU')
    return obj

def implementation_target(state,oid,aid):
    node=state['nodes'].get(oid)
    if node is None or node['parentId']==aid:return object_data(state,oid,aid)
    return movable_pou(state,oid,aid)

ORGANIZATION_SCHEME='application-organization-v1'

def task_text(s):
    if s['kind']=='null' and s['value'] is None:return u'None'
    if s['kind']=='bool' and type(s['value']) is bool:return text_type(s['value'])
    if s['kind'] in ('text','integer','enum','guid') and isinstance(s['value'],string_types):return s['value']
    raise Rejection('Unconfirmed native task field representation')

def task_inventory(state,args,order):
    aid=args['applicationId'];nodes=state['nodes'];tasks=[];programs=[];failures=[]
    for oid in order:
        n=nodes[oid]
        if n['applicationId']!=aid:continue
        if n['nativeTypeId']=='98a2708a-9b18-4f31-82ed-a1465b24fa2d' or 'taskFields' in n:
            tasks.append(dict(taskId=oid,path=n['path'],rawFields=dict((k,task_text(n['taskFields'][k])) for k in TASK_FIELDS),
                watchdog=dict((k,task_text(n['watchdog'][k])) for k in ('enabled','time','time_unit','sensitivity')),
                rawCalls=n['calls'],callsComplete=True,unavailableFields=[]))
        if n['nativeTypeId']!=POU:continue
        if n['declaration'] is None:
            failures.append(dict(objectId=oid,path=n['path'],stage='program-resolution-read',reason='Native POU has no readable PROGRAM declaration; identity resolution incomplete'))
        else:
            code=re.sub(r'\(\*.*?\*\)',' ',n['declaration'],flags=re.S)
            code=re.sub(r'\{[^{}]*\}',' ',re.sub(r'//[^\r\n]*',' ',code))
            header=re.match(r'\s*PROGRAM\s+([A-Za-z_][A-Za-z0-9_]*)\b',code,re.I)
            if header and header.group(1).lower()==n['path'][-1].lower():programs.append(dict(objectId=oid,path=n['path']))
    return dict(projectId=args['projectId'],applicationId=aid,targetKind='application',projectPath=state['projectPath'],
        applicationPath=nodes[aid]['path'],tasks=tasks,programs=programs,resolutionReadFailures=failures,enumerationFailures=[],coverageComplete=not failures)

def task_version(inventory):
    return digest(['task-configuration-v1',inventory['projectId'],inventory['applicationId'],
        sorted(inventory['tasks'],key=lambda task:task['taskId']),inventory['enumerationFailures']])

TASK_TYPE='98a2708a-9b18-4f31-82ed-a1465b24fa2d'
TASK_CONFIG_TYPE='ae1de277-a207-4a28-9efb-456c06bd52f3'
TASK_CALL_TYPE='413e2a7d-adb1-4d2c-be29-6ae6e4fab820'

def task_root_program(state,inventory,oid,expected_hash):
    aid=inventory['applicationId']
    program=object_data(state,oid,aid)
    label=program['path'][-1].lower()
    definitions=[n['objectId'] for n in state['nodes'].values() if n['nativeTypeId']==POU and n['applicationId']==aid and n['path'][-1].lower()==label]
    if (definitions!=[oid] or program['contentHash']!=expected_hash or
        dict(objectId=oid,path=program['path']) not in inventory['programs']):raise Rejection('Expected unique current root ST PROGRAM')
    return dict((k,program[k]) for k in ('objectId','applicationId','path','contentHash'))

def task_binding_target(state,args,inventory,creating):
    aid=args['applicationId'];nodes=state['nodes'];cfg=args['taskConfigurationId']
    if not inventory['coverageComplete'] or task_version(inventory)!=args['expectedTaskVersion']:raise Rejection('Task inventory or version differs')
    configs=[n for n in nodes.values() if n['nativeTypeId']==TASK_CONFIG_TYPE and n['parentId']==aid]
    if len(configs)!=1 or configs[0]['objectId']!=cfg or configs[0]['applicationId']!=aid or configs[0]['path'][:-1]!=nodes[aid]['path']:
        raise Rejection('Expected unique root task configuration')
    if creating:
        name=args['name']
        if not re.match(r'^[A-Za-z_][A-Za-z0-9_]{0,62}\Z',name) or type(args['intervalMs']) not in int_types or not 1<=args['intervalMs']<=60000:
            raise Rejection('Invalid new task name or interval')
        if any(n['parentId']==cfg and n['path'][-1].lower()==name.lower() for n in nodes.values()):raise Rejection('Task name already in use')
    cyclic=[]
    for t in inventory['tasks']:
        n=nodes[t['taskId']]
        if n['nativeTypeId']!=TASK_TYPE or n['parentId']!=cfg or n['path'][:-1]!=configs[0]['path']:raise Rejection('Existing task belongs to another configuration')
        if n['taskFields']['kind_of_task']['kind']=='enum' and t['rawFields']['kind_of_task']=='Cyclic':cyclic.append(t['taskId'])
    if not cyclic:raise Rejection('No confirmed native Cyclic value')
    program=task_root_program(state,inventory,args['programId'],args['expectedProgramHash'])
    label=program['path'][-1].lower()
    if not creating:
        if args['taskId'] not in cyclic:raise Rejection('Expected an existing native Cyclic task')
        task=nodes[args['taskId']]
        for call,comment in task['calls']:
            if not re.match(r'^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*\Z',call):raise Rejection('Existing call name cannot be resolved')
            if call.split('.')[-1].lower()==label:raise Rejection('Target PROGRAM already occurs in task')
        task_call_leaves(state,task)
    return program,cyclic[0]

def replacement_source(state,args,inventory):
    old=task_root_program(state,inventory,args['oldProgramId'],args['expectedOldProgramHash'])
    label=old['path'][-1].lower()
    calls=state['nodes'][args['taskId']]['calls']
    index=args['expectedCallOrder']
    if (type(index) not in int_types or not 0<=index<len(calls) or calls[index]!=args['expectedCall'] or
        calls[index][0].lower()!=label or sum(1 for name,comment in calls if name.split('.')[-1].lower()==label)!=1):
        raise Rejection('Original program, call index or raw row differs')
    return old

def task_factory_state(before,factory,oid,args):
    n=factory['nodes'][oid];cfg=args['taskConfigurationId']
    if (set(n)!=set(('objectId','applicationId','parentId','path','nativeTypeId','calls','taskFields','watchdog','declaration','implementation','embeddedObjectTypes')) or
        oid in before['nodes'] or n['nativeTypeId']!=TASK_TYPE or n['applicationId']!=args['applicationId'] or
        n['parentId']!=cfg or n['path']!=before['nodes'][cfg]['path']+[args['name']] or n['calls']!=[] or
        n['declaration'] is not None or n['implementation'] is not None or n['embeddedObjectTypes']!=[]):raise ValueError('Task factory returned unexpected identity or defaults')
    expected=dict(before,nodes=dict(before['nodes']))
    expected['nodes'][oid]=n
    if expected!=factory:raise ValueError('Task factory changed other project state')

def task_period_state(factory,period,oid,cyclic_id,interval):
    expected=copy.deepcopy(factory);fields=expected['nodes'][oid]['taskFields']
    fields['kind_of_task']=factory['nodes'][cyclic_id]['taskFields']['kind_of_task']
    fields['interval']['value']='t#%dms'%interval
    if fields['interval']['kind']!='text' or fields['interval_unit']['value']!='ms' or expected!=period:
        raise ValueError('Task cycle or factory defaults changed unexpectedly')

def task_call_node(task,name,oid):
    return dict(objectId=oid,parentId=task['objectId'],applicationId=task['applicationId'],path=task['path']+[name],
        nativeTypeId=TASK_CALL_TYPE,declaration=None,implementation=None,embeddedObjectTypes=[])

def task_call_leaves(state,task):
    nodes=state['nodes']
    leaves=[n for n in nodes.values() if n['parentId']==task['objectId'] and n['nativeTypeId']==TASK_CALL_TYPE]
    parents=set(n['parentId'] for n in nodes.values())
    by_name=dict((n['path'][-1],n) for n in leaves)
    if len(by_name)!=len(leaves) or sorted(by_name)!=sorted(row[0] for row in task['calls']):
        raise Rejection('Expected one native call leaf for each distinct call path')
    for n in leaves:
        if n['objectId'] in parents or n!=task_call_node(task,n['path'][-1],n['objectId']):
            raise Rejection('Task call proxy is not a plain native leaf')
    return by_name

def retained_call_ids(before,after,oid,renamed=None):
    # Both pous.add and pous.replace can recreate the target task's call proxies.
    task=before['nodes'][oid]
    prior=task_call_leaves(before,task)
    current=task_call_leaves(after,after['nodes'][oid])
    nodes=dict(before['nodes'])
    for name,_ in task['calls']:
        key=prior[name]['objectId']
        label=renamed[1] if renamed and name==renamed[0] else name
        if label not in current:raise ValueError('Missing retained task call leaf')
        new=current[label]['objectId']
        if new!=key and new in before['nodes']:
            raise ValueError('Refreshed task call leaf has no unique original')
        del nodes[key]
        nodes[new]=task_call_node(task,label,new)
    return dict(before,nodes=nodes)

def task_bound_state(period,bound,oid,program):
    new=set(bound['nodes'])-set(period['nodes'])
    if len(new)!=1:raise ValueError('Expected one native task-call node')
    call_id=new.pop();name=program['path'][-1]
    expected=copy.deepcopy(period);task=expected['nodes'][oid];task['calls'].append([name,''])
    expected['nodes'][call_id]=task_call_node(task,name,call_id)
    if bound!=expected:raise ValueError('Appended call or retained project state differs')
    return expected

def task_replaced_state(before,after,args,name):
    oid=args['taskId'];previous=args['expectedCall']
    expected=copy.deepcopy(retained_call_ids(before,after,oid,(previous[0],name)));task=expected['nodes'][oid]
    task['calls'][args['expectedCallOrder']]=[name,previous[1]]
    if expected!=after:raise ValueError('Replacement changed other calls or project state')
    return expected

def changed_call_result(before,after,args,program,old,controller,disk):
    task=args['taskId']
    result=dict(taskId=task,taskConfigurationId=args['taskConfigurationId'],program=program,
                controller=controller,taskConfigurationPath=before['nodes'][task]['path'][:-1],
                programEmbeddedObjectTypes=before['nodes'][program['objectId']]['embeddedObjectTypes'],savedDiskHash=disk)
    name=program['path'][-1]
    if old is None:
        result.update(afterAppend=after,appendedCall=dict(order=len(before['nodes'][task]['calls']),programId=program['objectId'],raw=[name,'']))
    else:
        previous=args['expectedCall']
        result.update(afterReplace=after,oldProgram=old,oldProgramEmbeddedObjectTypes=before['nodes'][old['objectId']]['embeddedObjectTypes'],
            replacedCall=dict(order=args['expectedCallOrder'],oldProgramId=old['objectId'],programId=program['objectId'],previousRaw=previous,raw=[name,previous[1]]))
    return result

def created_task_result(before,after,task_id,args,program,controller,disk):
    task=next(t for t in after['tasks'] if t['taskId']==task_id)
    return dict(taskId=task_id,taskConfigurationId=args['taskConfigurationId'],created=True,
        intervalMs=args['intervalMs'],before=before,task=task,program=program,controller=controller,
        taskConfigurationPath=task['path'][:-1],savedDiskHash=disk,
        calls=[dict(order=0,applicationId=program['applicationId'],programId=program['objectId'],raw=task['rawCalls'][0])])

def saved_task_version(state,args,order):
    inventory=task_inventory(state,args,order)
    version=task_version(inventory)
    return dict(after=inventory,configurationVersion=version,taskConfigurationVersion=version)

def task_patch(state,args,inventory):
    if args['expectedTaskVersion']!=task_version(inventory):raise Rejection('Task configuration version differs')
    node=state['nodes'].get(args['taskId'])
    if not node or node['applicationId']!=args['applicationId'] or 'taskFields' not in node:raise Rejection('Expected existing task in selected Application')
    fields=node['taskFields']
    if task_text(fields['kind_of_task'])!='Cyclic' or task_text(fields['interval_unit'])!='ms':raise Rejection('Expected cyclic task with millisecond units')
    interval=task_text(fields['interval']);priority=task_text(fields['priority'])
    match=re.match(r'^(?:t#([0-9]+)ms|([0-9]+))\Z',interval,re.I)
    if not match or not re.match(r'^[0-9]+\Z',priority):raise Rejection('Unknown interval or priority')
    old_ms=int(match.group(1) or match.group(2));old_priority=int(priority)
    if not 1<=old_ms<=60000 or not 0<=old_priority<=31:raise Rejection('Current task configuration outside supported range')
    changes=[]
    for key,field,old,low,high,fmt in (('intervalMs','interval',old_ms,1,60000,'t#%dms'),('priority','priority',old_priority,0,31,'%d')):
        if key not in args:continue
        value=args[key]
        if type(value) not in int_types or not low<=value<=high:raise Rejection('Task value outside supported integer range')
        if value!=old:
            if fields[field]['kind']!='text':raise Rejection('Task setter requires a native text field')
            changes.append((field,fmt%value))
    if 'intervalMs' not in args and 'priority' not in args:raise Rejection('Expected intervalMs or priority')
    return changes

def organization_view(state,project_id,aid):
    nodes=state['nodes'];children={};rows=[]
    for oid,n in nodes.items():children.setdefault(n['parentId'],[]).append(oid)
    def visit(oid,pid):
        n=nodes[oid];d=n['declaration'];i=n['implementation'];kind=n['nativeTypeId'];folder=n.get('isFolder') is True
        if folder!=(kind==FOLDER) or n['applicationId']!=aid or pid is not None and n['path'][:-1]!=nodes[pid]['path']:
            raise Rejection('Incomplete native folder, Application or parent path')
        rows.append(dict(objectId=oid,parentId=pid,name=n['path'][-1],path=n['path'],nativeTypeId=kind,isFolder=folder,
            sourceHash=digest([normalize_source(d or ''),normalize_source(i or '')]) if d is not None or i is not None else None))
        if oid==aid or folder or kind in (METHOD,PROPERTY,ACCESSOR) or kind==POU and d is not None and i is not None:
            for child in children.get(oid,[]):visit(child,oid)
    visit(aid,None);rows.sort(key=lambda n:n['objectId'])
    return dict(scheme=ORGANIZATION_SCHEME,projectId=project_id,applicationId=aid,nodes=rows,version=digest([ORGANIZATION_SCHEME,project_id,aid,rows]))

def organization_target(state,args,moving):
    nodes=state['nodes'];aid=args['applicationId'];target=args['targetParentId'] if moving else args['parentId']
    if moving:
        obj=movable_pou(state,args['objectId'],aid);source=nodes[args['objectId']];name=obj['path'][-1]
        if source['parentId']!=args['sourceParentId'] or aid not in (source['parentId'],target) and source['parentId']!=target:
            raise Rejection('Only root-folder moves with the current source parent are supported')
    else:
        name=args['name']
        if target!=aid or not re.match(r'^[A-Za-z_][A-Za-z0-9_]{0,62}\Z',name):raise Rejection('Expected Application root and IEC folder name')
    parent=nodes.get(target)
    if not parent or target!=aid and (parent['parentId']!=aid or parent['applicationId']!=aid or
            parent['nativeTypeId']!=FOLDER or parent.get('isFolder') is not True or parent['path'][:-1]!=nodes[aid]['path']):
        raise Rejection('Expected Application or its direct native folder')
    if any(n['parentId']==target and n['objectId']!=args.get('objectId') and n['path'][-1].lower()==name.lower() for n in nodes.values()):
        raise Rejection('Target sibling name collision')
    return parent

def organization_after(before,after,args,moving,parent):
    nodes=before['nodes'];expected=copy.deepcopy(before)
    if moving:
        oid=args['objectId'];old=nodes[oid]['path'];new=parent['path']+[old[-1]]
        for key in organization_subtree(nodes,oid):
            n=expected['nodes'][key]
            if n['path'][:len(old)]!=old:raise ValueError('Subtree path differs from its native parent chain')
            n['path']=new+n['path'][len(old):]
        expected['nodes'][oid]['parentId']=parent['objectId']
    else:
        added=set(after['nodes'])-set(nodes)
        if len(added)!=1:raise ValueError('Folder factory must add exactly one identity')
        oid=added.pop()
        expected['nodes'][oid]=dict(objectId=oid,parentId=parent['objectId'],applicationId=args['applicationId'],
            path=parent['path']+[args['name']],nativeTypeId=FOLDER,isFolder=True,declaration=None,implementation=None,embeddedObjectTypes=[])
    if after!=expected:raise ValueError('Native organization changed other project state')
    return oid,expected

def organization_subtree(nodes,oid):
    children={}
    for key,n in nodes.items():children.setdefault(n['parentId'],[]).append(key)
    pending=[oid]
    while pending:
        key=pending.pop()
        yield key
        pending.extend(children.get(key,[]))

def organization_result(state,args,oid,moving,changed,prior):
    aid=args['applicationId'];current=organization_view(state,args['projectId'],aid)
    if moving:
        obj=movable_pou(state,oid,aid)
        header,source=pou_header(obj['declaration'])
        obj.update(parentId=state['nodes'][oid]['parentId'],pouType=header.group(1).lower(),pouTypeSource='native-pou-type-id-and-declaration-header')
        if obj['pouType']=='function':obj['returnType']=re.match(r'\s*:\s*([^\r\n]+)',source[header.end():]).group(1).strip()
        action=dict(action='move',objectId=oid,sourceParentId=args['sourceParentId'],targetParentId=args['targetParentId'],status='returned')
    else:
        obj=next(n for n in current['nodes'] if n['objectId']==oid)
        action=dict(action='create_folder',parentId=aid,name=args['name'],status='returned')
    return dict(projectId=args['projectId'],object=obj,changed=changed,noOp=not changed,actions=[action] if changed else [],structureVersion=current['version'],
        structuralEvidence=dict(scheme=ORGANIZATION_SCHEME,beforeVersion=prior['version'],afterVersion=current['version'],verified=True,
            sourceAndChildrenPreserved=True,readableTasksPreserved=True,beforeNodeCount=len(prior['nodes']),afterNodeCount=len(current['nodes'])))

def normalize_source(value):
    return value.replace('\r\n','\n').replace('\r','\n')

def object_data(state,oid,aid,read_children=False,allow_folder=False):
    row=state['nodes'].get(oid)
    if row is None or row['applicationId']!=aid or aid not in state['applications']:raise Rejection('Object is outside the selected Application')
    parent=state['nodes'].get(row['parentId'])
    if parent is None or row['path'][:-1]!=parent['path']:raise Rejection('Object parent path differs')
    if row['parentId']!=aid and not (allow_folder and row['nativeTypeId']==POU and parent['nativeTypeId']==FOLDER and parent.get('isFolder') is True and parent['applicationId']==aid and parent['parentId']==aid and parent['path'][:-1]==state['nodes'][aid]['path']):
        raise Rejection('Object parent is outside the supported scope')
    if row['nativeTypeId'] in (STRUCT,'ffbfa93a-b94d-45fc-a329-229860183b1d') and isinstance(row['declaration'],string_types) and row['implementation'] is None and row['embeddedObjectTypes']==[] and not any(x['parentId']==oid for x in state['nodes'].values()):
        if aid not in state['applications'] or not row['path'] or not row['path'][-1] or row['path'][:-1]!=state['nodes'][aid]['path']:
            raise Rejection('Declaration path differs from its Application')
        kind='gvl'
        if row['nativeTypeId']==STRUCT:
            kind=next((k for k in ('structure','enum','array') if declaration_matches(k,row['path'][-1],row['declaration'])),None)
            if kind is None:raise Rejection('Unsupported native DUT declaration')
        return dict(objectId=oid,applicationId=aid,path=row['path'],nativeTypeId=row['nativeTypeId'],embeddedObjectTypes=[],language='ST',objectType=kind,hasImplementation=False,declaration=row['declaration'],implementation='',contentHash=digest([row['declaration'].replace('\r\n','\n').replace('\r','\n'),'']))
    if row['nativeTypeId']!=POU or not supported_st_parts(row['embeddedObjectTypes']) or row['declaration'] is None or row['implementation'] is None:raise Rejection('Native ST POU evidence missing')
    if any(x['parentId']==oid for x in state['nodes'].values()) and not (read_children and method_parent_declaration(row['declaration'])):raise Rejection('POU with child objects not supported')
    m,_=pou_header(row['declaration'])
    if not m or m.group(2).lower()!=row['path'][-1].lower():raise Rejection('Ordinary same-name POU header required')
    d=row['declaration'];i=row['implementation']
    return dict(objectId=oid,applicationId=aid,path=row['path'],nativeTypeId=row['nativeTypeId'],embeddedObjectTypes=row['embeddedObjectTypes'],language='ST',objectType='function_block' if m.group(1).upper()=='FUNCTION_BLOCK' else 'st_pou',hasImplementation=True,declaration=d,implementation=i,contentHash=digest([normalize_source(d),normalize_source(i)]))

DEVICE_TYPE='225bfe47-7336-4dbc-9419-4105a7c831fa'
ROOT_DESCRIPTION=dict(type='4102',id='10f4 0002',version='3.5.11.11')
DERIVED_DESCRIPTION=dict(type='40005',id='10F4 0005',version='00.00.00.10')
DERIVED_PORTS=[dict(id=1,role='Child',interface='Common.PCI',hostPath=-1),dict(id=2,role='Parent',interface='Inovance:System',hostPath=1)]

def validate_build_context(state,context):
    nodes=state['nodes'];children=context['children'];devices=context['devices']
    build_state_view(state)
    if set(context)!=set(['scheme','children','devices']) or context['scheme']!='resident-build-context-v1' or set(children)!=set(nodes)|set(['$project']):raise ValueError('Build tree coverage incomplete')
    seen=[]
    for parent,ids in children.items():
        if not isinstance(ids,list):raise ValueError('Build children are not ordered records')
        for oid in ids:
            if oid not in nodes or nodes[oid]['parentId']!=(None if parent=='$project' else parent):raise ValueError('Build ancestry differs')
            seen.append(oid)
    if len(seen)!=len(set(seen)) or set(seen)!=set(nodes):raise ValueError('Duplicate/missing build tree identity')
    if set(devices)!=set(k for k,v in nodes.items() if v['nativeTypeId']==DEVICE_TYPE):raise ValueError('Device coverage differs')
    for oid,dev in devices.items():
        if set(dev)!=set(['identity','connectors']) or set(dev['identity'])!=set(['type','id','version']) or not all(isinstance(x,string_types) and x for x in dev['identity'].values()):raise ValueError('Incomplete device identity')
        ids=[]
        for port in dev['connectors']:
            if set(port)!=set(['id','role','interface','hostPath']) or type(port['id']) not in int_types or type(port['hostPath']) not in int_types or not isinstance(port['role'],string_types) or not isinstance(port['interface'],string_types):raise ValueError('Incomplete connector')
            ids.append(port['id'])
        if len(ids)!=len(set(ids)):raise ValueError('Duplicate connector')

def build_source_version(state,aid):
    return digest(dict(applicationId=aid,projectPath=state['projectPath'],projectHandle=state['projectHandle'],
        sources=dict((k,v) for k,v in state['nodes'].items() if v['declaration'] is not None or v['implementation'] is not None)))

def build_state_view(state):
    dependencies(state)
    owned=state['openedProjects'].get(str(state['projectHandle']))
    validate_owned_projects(dict(returned=owned,primary=owned,all=list(state['openedProjects'].values()),readErrors=[]),state['projectPath'],state['projectHandle'])
    return dict((k,v) for k,v in state.items() if k!='openedProjects')

def compiler_reference_addition(before,after,pre,aid,support):
    """Validate exact one appended reference; retain every original row and unknown field."""
    checked_compiler_library_support(support)
    if aid not in before['applications']:raise ValueError('Compiler library Application differs')
    managers=[r for r in before['nodes'].values() if r.get('applicationId')==aid and r.get('nativeTypeId')=='adb5cb65-8e1d-4a00-b70a-375ea27582f3']
    changed=[oid for oid in before['nodes'] if digest(before['nodes'][oid])!=digest(after['nodes'].get(oid))]
    if len(managers)!=1 or changed!=[managers[0]['objectId']]:raise ValueError('Compiler library change is not confined to unique Application manager')
    manager=managers[0];oid=manager['objectId'];updated=after['nodes'][oid]
    if manager['parentId']!=aid:raise ValueError('Compiler library manager is not Application child')
    root=before['nodes'][aid];visited=set()
    while root['parentId'] is not None:
        if root['objectId'] in visited:raise ValueError('Cyclic Application ancestry')
        visited.add(root['objectId']);root=before['nodes'][root['parentId']]
    if pre['devices'].get(root['objectId'],{}).get('identity')!=ROOT_DESCRIPTION:raise ValueError('Compiler library change outside verified AM610')
    if digest(dict((k,v) for k,v in manager.items() if k!='directLibraries'))!=digest(dict((k,v) for k,v in updated.items() if k!='directLibraries')):raise ValueError('Compiler changed library manager fields')
    old=manager['directLibraries'];new=updated['directLibraries']
    if not isinstance(old,list) or not isinstance(new,list) or len(new)!=len(old)+1 or digest(new[:-1])!=digest(old):raise ValueError('Compiler changed original library references/order')
    ids=[]
    for row in new:
        rid=row.get('id')
        if not isinstance(rid,string_types) or not re.match(r'^[1-9][0-9]*\Z',rid) or rid in ids:raise ValueError('Invalid or duplicate native reference identity')
        ids.append(rid)
    if any((r.get('name') or '').lower()=='#iecvaraccess' or (r.get('placeholder_name') or '').lower()=='iecvaraccess' for r in old):raise ValueError('Compiler dependency already present')
    r=new[-1]
    if digest(dict((k,v) for k,v in r.items() if k!='id'))!=digest(IEC_COMPILER_REFERENCE):raise ValueError('Unexpected compiler library reference')
    return dict(libraryManagerId=oid,applicationId=aid,index=len(old),reference=copy.deepcopy(r),supportHash=digest(support))

def build_conservation(before,after,pre,post,aid=None,support=None):
    """Only the two individually evidenced compiler effects; existing content stays exact."""
    validate_build_context(before,pre);validate_build_context(after,post)
    old=before['nodes'];new=after['nodes']
    if set(old)-set(new):raise ValueError('Compiler removed original node')
    library_additions=[]
    changed=[oid for oid,row in old.items() if digest(new[oid])!=digest(row)]
    if changed:
        if support is None:raise ValueError('Compiler changed existing node: '+changed[0])
        library_additions=[compiler_reference_addition(before,after,pre,aid,support)]
    added=sorted(set(new)-set(old))
    if len(added)>1:raise ValueError('Unexplained compiler-generated nodes')
    for k in set(before)|set(after):
        if k not in ('nodes','openedProjects') and (k not in before or k not in after or digest(before[k])!=digest(after[k])):raise ValueError('Build state changed: '+k)
    # Background library ownership is checked independently; direct references above are exact.
    for oid,dev in pre['devices'].items():
        if post['devices'].get(oid)!=dev:raise ValueError('Existing device/connector changed')
    if set(post['devices'])-set(pre['devices'])!=set(added):raise ValueError('Additional device coverage differs')
    if added:
        oid=added[0];r=new[oid];parent=r['parentId'];root=old.get(parent);dev=post['devices'][oid]
        expected=dict(objectId=oid,path=root['path']+['HwConfiguratioinDevice'] if root else [],parentId=parent,
            nativeTypeId=DEVICE_TYPE,applicationId=None,declaration=None,implementation=None,embeddedObjectTypes=[])
        if root is None or root['parentId'] is not None or pre['devices'].get(parent,{}).get('identity')!=ROOT_DESCRIPTION or r!=expected or dev!=dict(identity=DERIVED_DESCRIPTION,connectors=DERIVED_PORTS):raise ValueError('Unproven compiler-derived device')
        if any(x['identity']==DERIVED_DESCRIPTION for x in pre['devices'].values()):raise ValueError('Duplicate derived device')
        if post['children'][oid]!=[]:raise ValueError('Unexpected derived subtree')
    for parent,ids in pre['children'].items():
        if [x for x in post['children'][parent] if x not in added]!=ids:raise ValueError('Compiler reordered existing siblings')
    proof=dict(passed=True,addedDeviceIds=added,sourceUnchanged=True,directLibrariesUnchanged=not library_additions,taskCallsUnchanged=True)
    if library_additions:proof.update(originalDirectLibrariesUnchanged=True,compilerAddedDirectLibraries=library_additions)
    return proof

def checked_diagnostics(value,aid):
    if value.get('applicationId')!=aid or value.get('completed') is not True or value.get('diagnosticsComplete') is not True:raise ValueError('Incomplete compiler invocation/diagnostics')
    groups=value['categories'];rows=value['diagnostics']
    if not groups or not isinstance(rows,list):raise ValueError('Compiler coverage missing')
    keys=[]
    for group in groups:
        key=group['category'];keys.append(key)
        if not isinstance(key,string_types) or not key or group.get('endObserved') is not True or type(group.get('count')) not in int_types or group['count']!=sum(1 for r in rows if r.get('category')==key):raise ValueError('Compiler category incomplete')
    if len(keys)!=len(set(keys)):raise ValueError('Duplicate compiler category')
    for row in rows:
        if row.get('category') not in keys or row.get('severity') not in ('fatalerror','error','warning','information','text') or not isinstance(row.get('text'),string_types):raise ValueError('Invalid compiler diagnostic')
    errors=sum(1 for r in rows if r['severity'] in ('fatalerror','error'));warnings=sum(1 for r in rows if r['severity']=='warning')
    return dict(errorCount=errors,warningCount=warnings,buildPassed=errors==0)

def planned_initializer(before,args,obj,aid,disk,deps):
    action=args.get('action')
    member_edit=action in ('set-member-initializer','add-member-initializer')
    if (obj['objectType'] not in ('gvl','st_pou','function_block') or not (member_edit or action in ('add','set-initializer','add-initializer','set-type'))
        or (action not in ('add','set-type') and 'type' in args)
        or (action!='set-type' and 'expectedOldType' in args)
        or ('section' in args and (action=='set-type' or obj['objectType']!='function_block' or args['section'] not in ('VAR_INPUT','VAR_OUTPUT')
            or (action=='set-initializer' and 'expectedOldInitializer' not in args)))
        or (not member_edit and any(k in args for k in ('memberName','typeObjectId','expectedTypeHash')))
        or args.get('expectedSnapshot')!=digest(deps) or args.get('expectedDiskHash')!=disk):
        raise Rejection('Initializer target or version differs')
    patch=args['literalPatch'];old=patch['before'];new=patch['after'];start=patch['start']
    raw=obj['declaration'].encode('utf-16-le')
    if type(start) not in int_types or start<0:
        raise Rejection('Native initializer span differs from plan')
    offset=start*2
    if action=='add':
        name=args['name'];typ=args.get('type');value=args['initializer']
        struct_field_name(name)
        if old!='' or 'expectedOldInitializer' in args or not valid_scalar_literal(typ,value):
            raise Rejection('Expected one new initialized scalar')
        prefix=raw[:offset].decode('utf-16-le');tail=raw[offset:].decode('utf-16-le')
        ending=re.search(r'(\r\n|\r|\n)\Z',prefix)
        if (not ending or not re.match(r'[ \t]*END_VAR\b',tail,re.I)
            or new.lstrip(' \t')!=name+' : '+typ+' := '+value+';'+ending.group(1)):
            raise Rejection('New variable must occupy one line before END_VAR')
    elif action=='add-initializer':
        if old!='' or 'expectedOldInitializer' in args or new!=' := '+args['initializer'] or raw[offset:offset+2]!=b';\x00':
            raise Rejection('Native initializer insertion must precede the declaration semicolon')
    elif action=='add-member-initializer':
        member,sep,value=new.partition(' := ')
        if (old!='' or 'expectedOldInitializer' in args or raw[offset:offset+2]!=b')\x00'
            or member.lower()!=', '+args['memberName'].lower() or not sep or value!=args['initializer']):
            raise Rejection('Expected one named member insertion before the aggregate close')
    elif (not old or new!=args['initializer'] or args.get('expectedOldInitializer',old)!=old
          or raw[offset:offset+len(old)*2]!=old.encode('utf-16-le')):
        raise Rejection('Native initializer span differs from plan')
    if member_edit:
        dut=object_data(before,args['typeObjectId'],aid)
        type_name=dut['path'][-1].lower()
        matches=[n for n in before['nodes'].values() if n['applicationId']==aid and n['path'] and n['path'][-1].lower()==type_name]
        if dut['objectType']!='structure':raise Rejection('Root STRUCT required')
        fields=struct_fields(dut['declaration'],dut['path'][-1])[2]
        field_type=fields.get(args['memberName'].lower())
        if (obj['objectType']!='gvl' or dut['path'][:-1]!=before['nodes'][aid]['path']
            or len(matches)!=1 or dut['contentHash']!=args['expectedTypeHash']
            or not valid_scalar_literal(field_type,args['initializer'])
            or (action=='set-member-initializer' and (args.get('expectedOldInitializer')!=old or not valid_scalar_literal(field_type,old)))):
            raise Rejection('Member type binding or literal differs')
    prefix=raw[:offset]
    if action=='set-type':
        pos=patch.get('typeStart');old_type=args.get('expectedOldType');target=args.get('type')
        if (not valid_scalar_literal(old_type,old) or not valid_scalar_literal(target,new)
            or args.get('expectedOldInitializer')!=old or type(pos) not in int_types
            or pos<0 or pos+len(old_type)>start):
            raise Rejection('Type and initializer require two ordered verified spans')
        begin=pos*2;end=begin+len(old_type)*2
        if raw[begin:end].upper()!=old_type.encode('utf-16-le'):
            raise Rejection('Native variable type differs from the authorized old type')
        if old_type!=target:
            prefix=raw[:begin]+target.encode('utf-16-le')+raw[end:offset]
    planned=(prefix+new.encode('utf-16-le')+raw[offset+len(old)*2:]).decode('utf-16-le')
    if hashlib.sha256(planned.encode('utf-8')).hexdigest()!=patch['declarationHash']:
        raise Rejection('Native initializer result differs from the authorized declaration')
    return planned

def exact_library_reference(evidence,row):
    found=None
    refs=evidence['inventory']['references']
    if len(refs)!=len(evidence['managed']):raise ValueError('Managed identity coverage differs')
    identity=dict((k,v) for k,v in row.items() if k!='identity')
    for ref,managed in zip(refs,evidence['managed']):
        fields=ref['rawFields']
        if fields['name'].lower()==row['displayName'].lower():
            if found is not None or fields['is_placeholder'] or not fields['is_managed'] or fields['namespace']!=row['defaultNamespace'] or managed!=identity:
                raise Rejection('Conflicting or duplicate exact direct library')
            found=ref
        elif fields['namespace'].lower()==row['defaultNamespace'].lower():
            raise Rejection('Direct reference namespace collision')
        elif fields['is_managed'] and managed['company'].lower()==row['company'].lower() and managed['title'].lower()==row['title'].lower():
            raise Rejection('Another direct version of the same library exists')
        elif fields['is_placeholder'] and text_type(fields['placeholder_name']).lower()==row['title'].lower():
            raise Rejection('A same-name placeholder exists')
    return found

def added_library_state(before,after,previous,current,row,oid):
    added=exact_library_reference(current,row)
    if added is None or added['rawFields']['name']!=row['displayName']:raise ValueError('Added managed library missing')
    # Original batch evidence retains every original reference index and order.
    if current['inventory']['references']!=previous['inventory']['references']+[added] or current['managed'][:-1]!=previous['managed']:
        raise ValueError('Original direct references or managed identities changed')
    original=before['nodes'][oid]
    if added['order']!=len(original['directLibraries']) or added['rawFields']['id'] in [r['id'] for r in original['directLibraries']]:
        raise ValueError('Added reference order or native ID differs')
    manager=dict(original,directLibraries=original['directLibraries']+[added['rawFields']])
    if not library_edit_state_matches(before,after,oid,manager,row):raise ValueError('Other project state changed during library add')
    return added

def library_edit_state_matches(before,after,oid,manager,row):
    nodes=dict(before['nodes']);nodes[oid]=manager
    opened=dict(before['openedProjects'])
    new_handles=set(after['openedProjects'])-set(opened)
    if len(new_handles)==1:
        key=new_handles.pop()
        library=after['openedProjects'][key]
        repository_file=row['repositoryFile']
        if (os.path.isabs(repository_file) and os.path.isabs(library['path']) and
                normalized_path(library['path'])==normalized_path(repository_file)):
            opened[key]=dict(handle=int(key),path=library['path'],primary=False,library=True)
    return after==dict(before,nodes=nodes,openedProjects=opened)

def placeholder_target(inventory,args,row):
    matches=[ref for ref in inventory['references'] if ref['rawFields']['id']==args['placeholderReferenceId']]
    if len(matches)!=1:raise Rejection('Expected one placeholder with the requested native ID')
    target=matches[0];fields=target['rawFields']
    if fields['is_placeholder'] is not True or fields['is_managed'] is not False or fields['system_library'] is not False or not fields['placeholder_name']:
        raise Rejection('Expected an ordinary application placeholder')
    explicit=fields['explicit_redirection']
    if (inventory['placeholderConfigurationVersion']!=args['expectedPlaceholderVersion'] or explicit!=args['expectedExplicitRedirection'] or
            fields['is_redirected'] is not bool(explicit) or not row['displayName'] or fields['namespace']!=row['defaultNamespace']):
        raise Rejection('Placeholder version, override or namespace differs')
    if explicit is not None:
        if fields['effective_resolution']!=explicit:raise Rejection('Effective resolution differs from the explicit application override')
    elif any(fields[k] not in (None,u'',u'None') for k in ('effective_resolution','resolution_info')):
        raise Rejection('Existing resolution is not owned by the application')
    return target

def placeholder_opened_before(before,after,plan,row):
    opened=before['openedProjects'];remaining=after['openedProjects']
    removed=set(opened)-set(remaining)
    if not removed:return opened
    added=set(remaining)-set(opened)
    fields=plan['target']['rawFields'];explicit=fields['explicit_redirection']
    matches=[r for r in plan['catalog']['entries'] if r['displayName']==explicit and r['defaultNamespace']==fields['namespace']]
    if (len(removed)!=1 or len(added)!=1 or not explicit or explicit!=fields['effective_resolution'] or
            len(matches)!=1):raise ValueError('Unconfirmed previous placeholder library handle')
    previous=matches[0];file=previous['repositoryFile']
    identity_fields=[previous[k] for k in ('displayName','company','title','version','defaultNamespace','repositoryFile')]
    if (None in identity_fields or digest(identity_fields)!=previous['identity'] or not os.path.isabs(file) or
            normalized_path(file)==normalized_path(row['repositoryFile'])):raise ValueError('Unconfirmed previous installed library')
    keys=[k for k,h in opened.items() if os.path.isabs(h['path']) and normalized_path(h['path'])==normalized_path(file)]
    key=removed.pop();new_key=added.pop();h=opened[key]
    if (keys!=[key] or str(h['handle'])!=key or h!=dict(handle=int(key),path=h['path'],primary=False,library=True) or
            str(remaining[new_key]['handle'])!=new_key):raise ValueError('Released placeholder handle differs')
    kept=dict(opened);del kept[key]
    return kept

def clear_library_handles(before,after,previous,cleared):
    opened=before['openedProjects'];remaining=after['openedProjects']
    removed=set(opened)-set(remaining);added=set(remaining)-set(opened)
    if (len(removed)!=1 or len(added)!=1 or previous['explicit_redirection']!=previous['effective_resolution'] or
            cleared['effective_resolution']!=previous['default_resolution'] or cleared['resolution_info']!=u'设备解析'):
        raise ValueError('Unexpected library handle change during placeholder clear')
    old_key=removed.pop();new_key=added.pop()
    kept=dict(opened);del kept[old_key];kept[new_key]=remaining[new_key]
    if kept!=remaining:raise ValueError('Other open project changed during placeholder clear')
    for projects,key in ((opened,old_key),(remaining,new_key)):
        h=projects[key];file=h['path']
        if (not os.path.isabs(file) or str(h['handle'])!=key or h['primary'] is not False or h['library'] is not True or
                h!=dict(handle=int(key),path=file,primary=False,library=True) or
                sum(1 for p in projects.values() if normalized_path(p['path'])==normalized_path(file))!=1):
            raise ValueError('Clear requires a unique ordinary library handle')
    if normalized_path(opened[old_key]['path'])==normalized_path(remaining[new_key]['path']):
        raise ValueError('Clear did not switch library files')
    return opened[old_key]['path'],remaining[new_key]['path']

def verify_clear_catalog(catalog,paths,previous,cleared):
    if not catalog['enumerationComplete'] or catalog['failures'] or catalog['total']!=len(catalog['entries']):
        raise ValueError('Incomplete installed catalog during placeholder clear')
    for file,display,version in zip(paths,(previous['explicit_redirection'],cleared['effective_resolution']),('3.5.7.0','3.5.11.0')):
        rows=[r for r in catalog['entries'] if r['displayName']==display]
        by_file=[r for r in catalog['entries'] if os.path.isabs(r['repositoryFile']) and normalized_path(r['repositoryFile'])==normalized_path(file)]
        if len(rows)!=1 or rows!=by_file:raise ValueError('Clear library display name and file are not uniquely bound')
        row=rows[0]
        fields=[row[k] for k in ('displayName','company','title','version','defaultNamespace','repositoryFile')]
        if fields[1:5]!=['CAA Technical Workgroup','CAA Mathematics',version,'MATH'] or digest(fields)!=row['identity']:
            raise ValueError('Clear installed library identity differs')

def cleared_placeholder_state(before,after,plan,current,oid):
    original=plan['references'];target=plan['target'];cleared=current['target']
    fields=dict(target['rawFields'])
    for key in ('explicit_redirection','is_redirected','effective_resolution','resolution_info'):
        fields[key]=cleared['rawFields'][key]
    refs=list(original['inventory']['references'])
    refs[target['index']]=dict(target,rawFields=fields,resolutionStatus=cleared['resolutionStatus'])
    manager=dict(before['nodes'][oid]);direct=list(manager['directLibraries']);direct[target['order']]=fields;manager['directLibraries']=direct
    nodes=dict(before['nodes']);nodes[oid]=manager
    inventory=current['inventory']
    expected_inventory=dict(original['inventory'],references=refs,configurationVersion=inventory['configurationVersion'],
                            placeholderConfigurationVersion=inventory['placeholderConfigurationVersion'])
    if current['context']!=original['context'] or inventory!=expected_inventory or after!=dict(before,nodes=nodes):
        raise ValueError('Other project state changed during placeholder clear')
    return cleared

def resolved_placeholder_state(before,after,plan,current,row,oid):
    target=plan['target'];old=plan['references']['inventory'];new=current['inventory'];index=target['index']
    resolved=new['references'][index]
    fields=dict(target['rawFields'],explicit_redirection=row['displayName'],effective_resolution=row['displayName'],
                is_redirected=True,resolution_info=resolved['rawFields']['resolution_info'])
    refs=list(old['references']);refs[index]=dict(target,rawFields=fields,resolutionStatus='effective-resolution-reported')
    if new['references']!=refs or new['managers']!=old['managers']:
        raise ValueError('Placeholder resolution, declaration or other references changed unexpectedly')
    original=before['nodes'][oid]
    direct=list(original['directLibraries']);direct[target['order']]=fields
    expected=dict(before,openedProjects=placeholder_opened_before(before,after,plan,row))
    if not library_edit_state_matches(expected,after,oid,dict(original,directLibraries=direct),row):
        raise ValueError('Other project state changed during placeholder resolution')
    return resolved

class ResidentSession(object):
    def __init__(self,adapter,disk_hash,publish,admission=lambda:None,authorize_save=None):
        self.adapter=adapter;self.disk_hash=disk_hash;self.publish=publish;self.admission=admission;self.poison=None;self.secondary=[];self.previous_disk=None;self.edits=0;self.authorize_save=authorize_save
        self.structure_state=None;self.structures={}
        self.library_state=None;self.library_pages={}

    def read_libraries(self,request,before,args,disk,data):
        image=digest([before,disk])
        if self.library_state!=image:
            self.library_pages.clear()
            self.library_state=image
        cached=args.get('expectedVersion') is not None
        if not cached:
            if args['offset'] or args.get('fieldRead'):raise Rejection('Library continuation requires the original inventory version')
            inventory=self.adapter.libraries(before,args,disk)
            source=request['operationId']
            capture_hash=digest(inventory)
            if capture_hash not in self.library_pages:self.library_pages[capture_hash]=(inventory,set())
            self.library_pages[capture_hash][1].add(source)
        else:
            capture_hash=args['libraryCaptureHash'];source=args['librarySourceOperationId']
            captured=self.library_pages.get(capture_hash)
            if captured is None or source not in captured[1]:raise Rejection('Previous library inventory is unavailable')
            inventory=captured[0]
            if inventory['applicationId']!=args['applicationId'] or inventory['projectId']!=args['projectId'] or inventory['scope']['maxReferences']!=args['maxReferences']:
                raise Rejection('Library inventory scope differs')
        after=self.adapter.snapshot()
        observed_disk=self.disk_hash()
        self.publish('library-after.json',dict(state=after,diskHash=observed_disk))
        if before!=after or observed_disk!=disk:raise Conflict('Project changed during library inspection')
        data.update(libraryInventory=inventory,libraryCaptureHash=capture_hash,readOrigin=dict(
            kind='recorded-inventory' if cached else 'ide',inventoryOperationId=source))

    def read_catalog(self,before,disk,data):
        inventory=self.adapter.catalog_reader()
        after=self.adapter.snapshot()
        observed_disk=self.disk_hash()
        self.publish('catalog-after.json',dict(state=after,diskHash=observed_disk))
        if before!=after or disk!=observed_disk:raise Conflict('Project changed during installed catalog inspection')
        data['catalogInventory']=inventory

    def library_plan(self,state,args,disk,command):
        if command=='clear_placeholder':
            refs,ref=self.adapter.clear_evidence(state,args,disk,True)
            inv=refs['inventory']
            if (args['expectedReferenceVersion']!=inv['configurationVersion'] or args['expectedPlaceholderVersion']!=inv['placeholderConfigurationVersion'] or
                args['referenceCaptureHash']!=digest(inv)):raise Rejection('Clear reference evidence differs from the queried version')
            return dict(references=refs,target=refs['target']),ref,None,None
        resolving=command=='resolve_placeholder'
        catalog,native=self.adapter.catalog_reader(True)
        if catalog['enumerationComplete'] is not True or catalog['catalogVersion']!=args['expectedCatalogVersion']:
            raise Rejection('Installed catalog incomplete or version changed')
        ident=args['installedIdentity']
        selected=[row for row in catalog['entries'] if row['identity']==ident]
        if len(selected)!=1 or len(native.get(ident,[]))!=1:
            raise Rejection('Installed identity or default namespace differs')
        row=selected[0]
        refs=self.adapter.library_references(state,args,disk,row,resolving)
        inventory=refs['inventory']
        if args['expectedReferenceVersion']!=inventory['configurationVersion'] or args['referenceCaptureHash']!=digest(inventory):
            raise Rejection('Direct reference inventory differs from the queried version')
        if resolving:
            target=placeholder_target(inventory,args,row)
            exact=target if target['rawFields']['explicit_redirection']==row['displayName'] else None
            return dict(catalog=catalog,references=refs,target=target),self.adapter.native_placeholder(args),row,exact
        if row['defaultNamespace']!=args['expectedNamespace']:raise Rejection('Installed default namespace differs')
        exact=exact_library_reference(refs,row)
        if exact is None and len(inventory['references'])>=min(args['maxReferences'],2000):
            raise Rejection('Current enumeration limit cannot cover the added reference')
        return dict(catalog=catalog,references=refs),native[ident][0],row,exact

    def edited_library_evidence(self,state,args,disk,row,command):
        if command=='clear_placeholder':return self.adapter.clear_evidence(state,args,disk,False)[0]
        return self.adapter.library_references(state,args,disk,row,command=='resolve_placeholder')

    def verify_cleared(self,request,before,after,disk,plan,current,data):
        if before['openedProjects']!=after['openedProjects']:
            previous=plan['target']['rawFields'];cleared=current['target']['rawFields']
            paths=clear_library_handles(before,after,previous,cleared)
            catalog=self.adapter.catalog_reader()
            state=self.adapter.snapshot()
            proof=dict(requestHash=digest(request),catalog=catalog,ownershipRecord=self.adapter.ownership_record,
                       state=state,diskHash=self.disk_hash())
            self.publish('clear-handle-read.json',proof)
            if not proof['ownershipRecord'] or state!=after or proof['diskHash']!=disk:
                raise ValueError('Project changed or ownership unconfirmed during clear catalog read')
            verify_clear_catalog(catalog,paths,previous,cleared)
            data['clearHandleReadHash']=digest(proof)
            before=dict(before,openedProjects=state['openedProjects'])
        return cleared_placeholder_state(before,after,plan,current,request['args']['managerId'])

    def read_structure_page(self,request,before,args,disk,data):
        image=digest([before,disk])
        if image!=self.structure_state:self.structures.clear();self.structure_state=image
        prior=args.get('expectedVersion');offset=args['offset'];limit=args['limit']
        if prior is not None:
            if prior not in self.structures:raise Rejection('Previous structure page version is unavailable')
            inventory,source_id=self.structures[prior]
            if inventory['scope']['maxNodes']!=args['maxNodes']:raise Rejection('Structure inventory limit changed')
            origin='recorded-inventory'
        else:
            if offset:raise Rejection('Expected original structure page version')
            inventory=self.adapter.structure(before,args,disk);source_id=request['operationId'];origin='ide'
            prior=digest(dict(tool='project_structure',inventory=inventory));self.structures[prior]=(inventory,source_id)
        rows=inventory['nodes']
        if offset>len(rows):raise Rejection('Page exceeds original inventory')
        self.publish('structure.json',dict(inventory=inventory,inventoryOperationId=source_id))
        page=rows[offset:offset+limit];end=offset+len(page);more=end<len(rows);scope=inventory['scope']
        data.update(inventory)
        data.update(nodes=page,version=prior,readOrigin=dict(kind=origin,inventoryOperationId=source_id),
            page=dict(offset=offset,limit=limit,returned=len(page),retained=len(rows),nextOffset=end if more else None,
                      hasMore=more,truncated=scope['truncated'],total=len(rows) if scope['treeComplete'] else None))

    def handle(self,request):
        if self.poison is not None:raise Conflict('Resident session frozen; no further dispatch')
        dispatched=False;save_attempts=0;before=None;phase='admission'
        try:
            command=request['command'];args=request['args']
            creating=command in ('create_pou','create_declaration','create_method','create_property')
            method_edit=command=='change' and args.get('objectType')=='method'
            accessor_edit=command=='change' and args.get('objectType') in ('property_get','property_set')
            organizing=command in ('create_folder','move_object');moving=command=='move_object'
            task_update=command=='task_update';task_create=command=='task_create';task_binding=command in ('task_create','task_call_append','task_call_replace');task_write=task_update or task_binding
            resolving=command=='resolve_placeholder'
            clearing=command=='clear_placeholder'
            library=command=='add_library' or resolving or clearing
            if not organizing and not task_write and not library and command not in ('inspect','list','read','structure','libraries','catalog','tasks','change','add_struct_field','set_initializer','create_pou','create_declaration','create_method','create_property','build'):raise Rejection('Tool not adapted to resident mode')
            phase='initial-snapshot'
            before=self.adapter.snapshot()
            phase='snapshot-returned'
            disk=self.disk_hash();deps=dependencies(before)
            self.publish('before.json',dict(state=before,diskHash=disk))
            if self.previous_disk is not None and disk!=self.previous_disk:raise Conflict('Disk changed; cannot prove it is a manual save of this memory; no write permitted')
            apps=[dict(applicationId=a,path=before['nodes'][a]['path']) for a in before['applications']]
            aid=args.get('applicationId')
            if aid is None and len(apps)==1:aid=apps[0]['applicationId']
            if aid not in before['applications']:raise Rejection('Select an actual unique Application')
            version=digest(dict(dependencies=deps,diskHash=disk))
            data=dict(applications=apps,applicationId=aid,projectPath=before['projectPath'],projectHandle=before['projectHandle'],snapshot=digest(deps),residentVersion=version,diskHash=disk,sessionMode='resident',saved=False,reopened=False,closed=False,saveCalls=0,compileCalls=0,closeCalls=0,exitCalls=0,memoryModified=False,memoryEditsInSession=self.edits,externalDiskChange=self.previous_disk is not None and disk!=self.previous_disk,coverage='Application subtrees, source, tasks and direct library evidence; not complete device/I/O configuration')
            if command=='tasks' or task_write:
                task_order=list(self.adapter.node_order)
                self.publish('task-order.json',task_order)
                inventory=task_inventory(before,args,task_order)
                data.update(projectId=args['projectId'],configurationVersion=task_version(inventory),
                    configurationVersionScheme='task-configuration-v1',configurationOnly=True,runtimeObserved=False)
                if command=='tasks':data.update(inventory)
            if command=='libraries':self.read_libraries(request,before,args,disk,data)
            if command=='catalog':self.read_catalog(before,disk,data)
            if command=='structure':
                self.read_structure_page(request,before,args,disk,data)
            if command=='list':
                rows=[];excluded=[]
                for oid in sorted(before['nodes']):
                    row=before['nodes'][oid]
                    if row['applicationId']!=aid:continue
                    try:rows.append(readable_object(before,oid,aid))
                    except Conflict as error:excluded.append(dict(objectId=oid,path=row['path'],reason=text_type(error)))
                if args.get('expectedResidentVersion') is not None and args['expectedResidentVersion']!=version:raise Rejection('Object listing version changed; restart first page')
                offset=args.get('offset',0);limit=args.get('limit',50)
                if offset and not args.get('expectedResidentVersion'):raise Rejection('Resident continuation requires expectedResidentVersion')
                selected=rows[offset:offset+limit]
                data.update(objects=[dict((k,v) for k,v in r.items() if k not in ('declaration','implementation')) for r in selected],total=len(rows),complete=True,nextOffset=offset+len(selected) if offset+len(selected)<len(rows) else None,excluded=excluded)
            if command in ('read','change','add_struct_field','set_initializer'):
                reader=property_data if accessor_edit else method_data if method_edit else readable_object if command=='read' else implementation_target if command=='change' else object_data
                obj=reader(before,args['objectId'],aid);data.update(obj)
            if organizing or task_write or library or command in ('change','add_struct_field','set_initializer','create_pou','create_declaration','create_method','create_property'):
                insertion=None;planned=None
                if library:
                    if args['expectedDiskHash']!=disk:raise Rejection('Direct library disk version differs')
                    self.adapter.method_file_writable()
                    plan,native_lib,row,existing=self.library_plan(before,args,disk,command)
                    self.adapter.method_permission(args['managerId'])
                    self.publish('library-plan.json',plan)
                    inventory=plan['references']['inventory']
                    data.update(projectId=args['projectId'],managerId=args['managerId'],before=inventory,beforeReferenceVersion=inventory['configurationVersion'])
                    if not clearing:data.update(installedIdentity=row['identity'],installed=row,catalogVersion=args['expectedCatalogVersion'])
                    if resolving or clearing:
                        data.update(targetBefore=plan['target'],placeholderReferenceId=args['placeholderReferenceId'],
                                    beforePlaceholderVersion=inventory['placeholderConfigurationVersion'])
                elif task_binding:
                    if args['expectedDiskHash']!=disk:raise Rejection('Task disk version differs')
                    program,cyclic_id=task_binding_target(before,args,inventory,task_create)
                    old_program=replacement_source(before,args,inventory) if command=='task_call_replace' else None
                    context=self.adapter.task_factory_context(before,args)
                    self.adapter.method_file_writable()
                    self.publish('task-context.json',context)
                elif task_update:
                    if args['expectedDiskHash']!=disk:raise Rejection('Task disk version differs')
                    changes=task_patch(before,args,inventory)
                    self.adapter.method_file_writable()
                    actions=[]
                    data.update(taskId=args['taskId'],before=inventory,actions=actions,changed=bool(changes),noOp=not changes)
                elif organizing:
                    prior_structure=organization_view(before,args['projectId'],aid)
                    if args['expectedStructureVersion']!=prior_structure['version'] or args['expectedDiskHash']!=disk:raise Rejection('Structure or disk version differs')
                    parent=organization_target(before,args,moving)
                    self.adapter.method_file_writable()
                    self.adapter.method_permission(parent['objectId'],creating=True)
                    if moving:
                        self.adapter.method_permission(args['sourceParentId'],creating=True)
                        for key in organization_subtree(before['nodes'],args['objectId']):self.adapter.method_permission(key)
                elif command in ('create_method','create_property'):
                    parent=method_parent(before,args['parentId'],aid)
                    if (args['expectedParentHash']!=parent['contentHash'] or args['expectedSnapshot']!=digest(deps) or args['expectedDiskHash']!=disk
                        or command=='create_method' and not method_matches(args['name'],args['declaration'],args['returnType'],args['access'])):
                        raise Rejection('Method parent version or PUBLIC declaration differs')
                    if any(n['parentId']==args['parentId'] and n['path'][-1].lower()==args['name'].lower() for n in before['nodes'].values()):
                        raise Rejection('Method name collides with an existing direct child')
                    if command=='create_property':
                        h=property_header(args['declaration'],True)
                        writable=args.get('propertyMode')=='read-write'
                        if writable:
                            if (not isinstance(args.get('setDeclaration'),string_types) or not getter_declaration_matches(args['setDeclaration'])
                                or not isinstance(args.get('setImplementation'),string_types)):raise Rejection('Expected complete Set declaration and implementation')
                        elif 'setDeclaration' in args or 'setImplementation' in args:raise Rejection('Read-only Property does not accept Set source')
                        if (not h or h['name'].lower()!=args['name'].lower() or args['propertyType']!='DINT' or args['access']!='PUBLIC'
                            or args.get('propertyMode') not in (None,'read-only','read-write')
                            or not getter_declaration_matches(args['getDeclaration']) or not isinstance(args['getImplementation'],string_types)):
                            raise Rejection('Expected PUBLIC DINT Property and source for the requested accessors')
                    self.adapter.method_file_writable()
                    self.adapter.method_permission(args['parentId'],creating=True)
                elif accessor_edit:
                    if (obj['objectType']!=args['objectType'] or args['parentId']!=obj['propertyId'] or args['fbId']!=obj['fbId']
                        or args['expectedPropertyHash']!=obj['propertyContentHash'] or args['expectedAccessorVersion']!=obj['accessorVersion']
                        or args['expectedSnapshot']!=digest(deps) or args['expectedDiskHash']!=disk
                        or not getter_declaration_matches(args['declaration']) or not isinstance(args['implementation'],string_types)):
                        raise Rejection('Accessor parent chain, versions or source differs')
                    self.adapter.method_file_writable()
                    for key in ('fbId','propertyId','objectId'):self.adapter.method_permission(obj[key])
                elif method_edit:
                    if (args['parentId']!=obj['parentId'] or not method_matches(obj['path'][-1],args['declaration'],obj['methodReturnType'],obj['access'])
                        or not isinstance(args.get('implementation'),string_types)):
                        raise Rejection('Method edit must preserve parent, name, access and return type')
                    self.adapter.method_file_writable()
                    self.adapter.method_permission(obj['parentId'])
                    self.adapter.method_permission(obj['objectId'])
                elif creating:
                    valid=matches_pou(args,args['declaration']) if command=='create_pou' else (
                        args['objectType'] in ('gvl','structure','enum','array') and declaration_matches(args['objectType'],args['name'],args['declaration'],True))
                    if (args['parentId']!=aid or args['expectedSnapshot']!=digest(deps)
                        or not re.match(r'^[A-Za-z_][A-Za-z0-9_]{0,62}\Z',args['name']) or not valid):
                        raise Rejection('Current Application root, snapshot and matching declaration required')
                    if any(n['nativeTypeId']!='f8a58466-d7f6-439f-bbb8-d4600e41d099' and n['path'][-1].lower()==args['name'].lower()
                           and (n['applicationId']==aid or (n['applicationId'] is None and n['declaration'] is not None)) for n in before['nodes'].values()):
                        raise Rejection('A visible object already has the requested name')
                elif command=='add_struct_field':
                    if args.get('expectedSnapshot')!=digest(deps) or args.get('expectedDiskHash')!=disk:raise Rejection('Structure project or disk version changed')
                    planned,insertion=plan_struct_field(obj,args)
                elif command=='set_initializer':
                    planned=planned_initializer(before,args,obj,aid,disk,deps)
                elif not obj['hasImplementation'] or args.get('objectType') is not None or args.get('declaration')!=obj['declaration'] or not isinstance(args.get('implementation'),string_types):raise Rejection('Resident mode only replaces implementation; declaration must match exactly')
                if args.get('expectedResidentVersion')!=version or (not creating and not organizing and not task_write and not library and args.get('expectedHash')!=obj['contentHash']):raise Rejection('Current memory or disk differs; reread before deciding')
                self.publish('checkpoint.json',dict(request=request,state=before,diskHash=disk,residentVersion=version))
                again=self.adapter.snapshot()
                self.publish('predispatch.json',dict(state=again,diskHash=self.disk_hash()))
                folder_edit=command=='change' and args.get('objectType') is None and before['nodes'][args['objectId']]['parentId']!=aid
                if dependencies(again)!=deps or ((library or task_write or organizing or creating or method_edit or accessor_edit or folder_edit) and again!=before) or self.disk_hash()!=disk:raise Rejection('State changed before dispatch')
                if task_binding and self.adapter.task_factory_context(again,args)!=context:raise Rejection('Task factory context changed before dispatch')
                if library:
                    fresh,native_lib,row,existing=self.library_plan(again,args,disk,command)
                    self.publish('library-predispatch.json',fresh)
                    if fresh!=plan:raise Rejection('Direct library plan changed before dispatch')
                    self.adapter.method_permission(args['managerId'])
                    if (resolving or clearing) and existing is None and (self.adapter.snapshot()!=before or self.disk_hash()!=disk):
                        raise Conflict('Project changed during final placeholder plan')
                if (library and existing is not None) or (task_update and not changes) or (moving and args['sourceParentId']==args['targetParentId']) or (command=='change' and args['implementation']==obj['implementation'] and args['declaration']==obj['declaration']) or (command=='set_initializer' and planned==obj['declaration']):
                    if library:
                        after=self.adapter.snapshot()
                        observed_disk=self.disk_hash()
                        self.publish('library-after.json',dict(state=after,diskHash=observed_disk))
                        if after!=before or observed_disk!=disk:raise Conflict('Project changed during exact direct library confirmation')
                    self.publish('no-op.json',dict(requestHash=digest(request),stateHash=digest(deps),unchanged=True))
                    data.update(noOp=True,persistedToProject=False,persistedToWorkingCopy=False)
                    if moving:data.update(organization_result(again,args,args['objectId'],True,False,prior_structure))
                    if library:data.update(changed=False,after=inventory,referenceVersion=inventory['configurationVersion'])
                    if resolving:
                        data.update(targetAfter=existing,placeholderVersion=inventory['placeholderConfigurationVersion'])
                    if task_update:data.update(after=inventory,taskConfigurationVersion=data['configurationVersion'])
                else:
                    if request.get('savePolicy')!='resident-confirmed-change-save-v1' or self.authorize_save is None:raise Rejection('Current automatic save protocol required')
                    expected=copy.deepcopy(deps)
                    action=args['action'] if command=='set_initializer' else {'add_library':'add-library','resolve_placeholder':'resolve-placeholder','clear_placeholder':'clear-placeholder','task_create':'create-task','task_call_append':'append-task-call','task_call_replace':'replace-task-call','task_update':'update-task-config','create_folder':'create-folder','move_object':'move-object','add_struct_field':'add-struct-field','create_property':'create-property','change':('replace-get-text' if args['objectType']=='property_get' else 'replace-set-text') if accessor_edit else 'replace-method-text' if method_edit else 'replace-implementation','create_method':'create-method','create_pou':'create-pou','create_declaration':'create-declaration'}[command]
                    if planned is not None:expected['nodes'][args['objectId']]['declaration']=planned
                    elif command=='change':expected['nodes'][args['objectId']].update(implementation=args['implementation'],declaration=args['declaration'])
                    dispatch=dict(operationId=request['operationId'],requestId=request['requestId'],action=action)
                    if insertion:dispatch['insertion']=insertion
                    self.publish('dispatch.json',dispatch)
                    self.admission()
                    if self.disk_hash()!=disk:raise Conflict('Disk changed at final dispatch gate')
                    dispatched=True;phase=action
                    is_pou=command=='create_pou';is_method=command=='create_method'
                    if clearing:native_lib.set_redirection(None)
                    elif resolving:
                        native_lib.set_redirection(row['displayName'])
                    elif library:
                        self.adapter.add_library(args['managerId'],native_lib)
                    elif task_create:
                        oid=self.adapter.create_task(args['taskConfigurationId'],args['name'])
                        factory=self.adapter.snapshot()
                        self.publish('factory.json',dict(objectId=oid,state=factory))
                        task_factory_state(before,factory,oid,args)
                        phase='initialize-task-cycle'
                        self.adapter.initialize_task(oid,cyclic_id,args['intervalMs'])
                        period=self.adapter.snapshot();self.publish('task-period.json',period)
                        task_period_state(factory,period,oid,cyclic_id,args['intervalMs'])
                        phase='bind-first-call'
                        self.adapter.append_task_call(oid,program['path'][-1])
                    elif command=='task_call_append':
                        oid=args['taskId']
                        self.adapter.append_task_call(oid,program['path'][-1])
                    elif command=='task_call_replace':
                        oid=args['taskId']
                        self.adapter.replace_task_call(oid,args['expectedCallOrder'],program['path'][-1],args['expectedCall'][1])
                    elif task_update:
                        oid=args['taskId'];expected_state=copy.deepcopy(before)
                        for field,value in changes:
                            phase='task-set-'+field
                            event=dict(field=field,nativeValue=value,status='started')
                            self.publish('task-set-'+field+'-start.json',dict(event))
                            readback=self.adapter.set_task_field(oid,field,value)
                            event.update(readback=readback,status='succeeded')
                            self.publish('task-set-'+field+'-end.json',event);actions.append(event)
                            if readback!=value:raise ValueError('Native task setter readback differs')
                            expected_state['nodes'][oid]['taskFields'][field]['value']=value
                        expected=dependencies(expected_state)
                    elif organizing:
                        if moving:self.adapter.move_object(args['objectId'],parent['objectId'])
                        else:self.adapter.create_folder(aid,args['name'])
                    elif command=='create_property':
                        oid=self.adapter.create_property(args['parentId'],args)
                        factory=self.adapter.snapshot();self.publish('factory.json',dict(objectId=oid,state=factory))
                        structure=property_tree(factory,oid,aid,factory=True)
                        p=factory['nodes'][oid];rows=structure['accessors']
                        ids=[oid]+[r['objectId'] for r in rows]
                        if (any(i in before['nodes'] for i in ids) or p['parentId']!=args['parentId'] or p['path']!=parent['path']+[args['name']]):
                            raise ValueError('Factory returned existing or unrelated Property/accessors')
                        baseline=dict(before,nodes=dict(before['nodes']))
                        for i in ids:baseline['nodes'][i]=factory['nodes'][i]
                        if factory!=baseline:raise ValueError('Property factory changed other project state')
                        self.adapter.method_permission(oid,creating=True)
                        getter=next(r['objectId'] for r in rows if r['name']=='Get')
                        setter=next((r['objectId'] for r in rows if r['name']=='Set'),None)
                        if writable and setter is None:raise ValueError('Factory omitted requested Set')
                        if setter is not None:self.adapter.method_permission(setter)
                        if setter is not None and not writable:
                            if self.adapter.snapshot()!=factory or self.disk_hash()!=disk:raise ValueError('Native defaults changed before Set removal')
                            self.admission()
                            self.publish('accessor-removal-intent.json',dict(propertyId=oid,setId=setter,requestHash=digest(request)))
                            self.adapter.remove_factory_set(setter)
                            del baseline['nodes'][setter]
                        current=self.adapter.snapshot()
                        if current!=baseline or self.disk_hash()!=disk:raise ValueError('Native Property/accessors changed before source write')
                        if not writable:self.publish('accessor-cleanup.json',dict(state=current,removedSetId=setter))
                        self.adapter.method_permission(getter)
                        self.adapter.replace_declaration(oid,args['declaration'])
                        self.adapter.replace_declaration(getter,args['getDeclaration'])
                        self.adapter.replace_implementation(getter,args['getImplementation'])
                        expected['nodes'][oid]=dict(p,declaration=args['declaration'])
                        expected['nodes'][getter]=dict(factory['nodes'][getter],declaration=args['getDeclaration'],implementation=args['getImplementation'])
                        baseline['nodes'][getter]=expected['nodes'][getter]
                        if writable:
                            self.adapter.replace_declaration(setter,args['setDeclaration'])
                            self.adapter.replace_implementation(setter,args['setImplementation'])
                            expected['nodes'][setter]=dict(factory['nodes'][setter],declaration=args['setDeclaration'],implementation=args['setImplementation'])
                            baseline['nodes'][setter]=expected['nodes'][setter]
                    elif creating:
                        if is_method:oid=self.adapter.create_method(args['parentId'],args)
                        elif is_pou:oid=self.adapter.create_root_pou(aid,args)
                        else:oid=self.adapter.create_root_declaration(aid,args)
                        factory=self.adapter.snapshot()
                        self.publish('factory.json',dict(objectId=oid,state=factory))
                        if oid in before['nodes']:raise ValueError('Factory returned an existing object')
                        created=method_data(factory,oid,aid,explicit=False) if is_method else object_data(factory,oid,aid)
                        if created['path']!=before['nodes'][args['parentId']]['path']+[args['name']]:raise ValueError('Factory target path differs')
                        if is_method:
                            if created['parentId']!=args['parentId'] or created['methodReturnType']!=args['returnType']:raise ValueError('Method factory parent or return type differs')
                            self.adapter.method_permission(oid)
                        elif is_pou:
                            if not created['hasImplementation'] or not matches_pou(args,created['declaration']):raise ValueError('Factory POU type or header differs')
                        else:
                            kind=args['objectType'];name=args['name']
                            if created['objectType']!=kind or not declaration_matches(kind,name,created['declaration']):raise ValueError('Factory declaration kind differs')
                            if kind=='array' and array_bounds(name,created['declaration'])!=array_bounds(name,args['declaration']):raise ValueError('Factory array bounds differ')
                        baseline=dict(before,nodes=dict(before['nodes']))
                        baseline['nodes'][oid]=factory['nodes'][oid]
                        if factory!=baseline:raise ValueError('Factory changed other project state')
                        self.adapter.replace_declaration(oid,args['declaration'])
                        if is_pou or is_method:self.adapter.replace_implementation(oid,args['implementation'])
                        expected['nodes'][oid]=dict(factory['nodes'][oid],declaration=args['declaration'],implementation=args['implementation'] if is_pou or is_method else None)
                    else:
                        oid=args['objectId']
                        if method_edit or accessor_edit:
                            if args['declaration']!=obj['declaration']:self.adapter.replace_declaration(oid,args['declaration'])
                            if args['implementation']!=obj['implementation']:self.adapter.replace_implementation(oid,args['implementation'])
                        elif planned is not None:self.adapter.replace_declaration(oid,planned)
                        else:self.adapter.replace_implementation(oid,args['implementation'])
                    after=self.adapter.snapshot();self.publish('after.json',dict(state=after,diskHash=self.disk_hash()))
                    actual=dependencies(after)
                    if library:
                        current_refs=self.edited_library_evidence(after,args,disk,row,command)
                        if clearing:
                            self.publish('library-cleared.json',current_refs)
                            changed_ref=self.verify_cleared(request,before,after,disk,plan,current_refs,data)
                        elif resolving:
                            self.publish('library-resolved.json',current_refs)
                            changed_ref=resolved_placeholder_state(before,after,plan,current_refs,row,args['managerId'])
                        else:
                            self.publish('library-added.json',current_refs)
                            changed_ref=added_library_state(before,after,plan['references'],current_refs,row,args['managerId'])
                        expected=actual
                    if task_binding:
                        if command=='task_call_replace':expected=dependencies(task_replaced_state(before,after,args,program['path'][-1]))
                        else:expected=dependencies(task_bound_state(period if task_create else retained_call_ids(before,after,oid),after,oid,program))
                        observed_context=self.adapter.task_factory_context(after,args)
                        self.publish('task-bound-context.json',observed_context)
                        if observed_context!=context:raise ValueError('Task configuration or controller changed after binding')
                        task_order=list(self.adapter.node_order)
                        self.publish('task-bound-order.json',task_order)
                    if task_update and after!=expected_state:raise ValueError('Task update changed other project state')
                    if organizing:
                        oid,expected_state=organization_after(before,after,args,moving,parent)
                        expected=dependencies(expected_state)
                    if creating:
                        baseline['nodes'][oid]=expected['nodes'][oid]
                        if after!=baseline:raise ValueError('POU source or other project state changed')
                    if method_edit or accessor_edit or folder_edit:
                        expected_state=dict(before,nodes=dict(before['nodes']))
                        expected_state['nodes'][oid]=expected['nodes'][oid]
                        if after!=expected_state:raise ValueError('Method edit changed other project state')
                    check=dict(equal=expected==actual,expected=expected,actual=actual)
                    self.publish('verification.json',check)
                    if not check['equal'] or self.disk_hash()!=disk:raise ValueError('Written state cannot be confirmed')
                    ready=dict(scheme=request['savePolicy'],requestHash=digest(request),beforeDisk=request['initialDisk'],projectPath=after['projectPath'],projectHandle=after['projectHandle'],stateHash=digest(build_state_view(after)))
                    phase='save-authorization';self.publish('save-ready.json',ready)
                    authorization=self.authorize_save(ready)
                    expected_authorization=dict(scheme=request['savePolicy'],requestHash=digest(request),readyHash=digest(ready),beforeDisk=request['initialDisk'])
                    if authorization!=expected_authorization:raise ValueError('Save authorization binding differs')
                    # Last public snapshot and lease check before invoking the synchronous save.
                    current=self.adapter.snapshot()
                    if build_state_view(current)!=build_state_view(after) or (task_write or library) and current!=after or self.disk_hash()!=disk:raise Conflict('State changed at final save gate')
                    if library and self.edited_library_evidence(current,args,disk,row,command)!=current_refs:
                        raise Conflict('Library evidence changed before save')
                    if (resolving or clearing) and (self.adapter.snapshot()!=after or self.disk_hash()!=disk):
                        raise Conflict('Project changed during final placeholder read before save')
                    self.admission()
                    call=dict(requestHash=digest(request),authorizationHash=digest(authorization),projectHandle=after['projectHandle'],projectPath=after['projectPath'],method='ScriptProject.save',attempt=1)
                    phase='save';self.publish('save-call.json',call)
                    save_attempts=1;self.adapter.save_current()
                    returned=dict(requestHash=digest(request),callHash=digest(call),returned=True)
                    self.publish('save-returned.json',returned)
                    phase='save-readback'
                    reads=[]
                    for label in ('first','second'):
                        read=self.adapter.saved_snapshot();read['diskHash']=self.disk_hash()
                        if library:read['libraryEvidence']=self.edited_library_evidence(read['state'],args,read['diskHash'],row,command)
                        if (resolving or clearing) and (self.adapter.snapshot()!=read['state'] or self.disk_hash()!=read['diskHash']):
                            raise Conflict('Saved state changed during placeholder readback')
                        if task_binding:read['taskContext']=self.adapter.task_factory_context(read['state'],args)
                        self.publish('save-read-'+label+'.json',read);reads.append(read)
                    first,second=reads
                    for read in reads:
                        dependencies(read['state'])
                        if read['dirtyBefore'] is not False or read['dirtyAfter'] is not False or build_state_view(read['state'])!=build_state_view(after) or read['diskHash']==disk:raise ValueError('Save returned without confirmed current state/file change')
                        if library:
                            saved_refs=dict(current_refs,inventory=dict(current_refs['inventory'],diskHash=read['diskHash']))
                            if read['state']!=after or read['libraryEvidence']!=saved_refs:raise ValueError('Saved direct library or project state differs')
                        if task_write and read['state']!=after:raise ValueError('Saved task state or open project ownership differs')
                        if task_binding and read['taskContext']!=context:raise ValueError('Saved task configuration or controller ownership differs')
                    if first['diskHash']!=second['diskHash'] or self.disk_hash()!=second['diskHash']:raise ValueError('Saved file version changed during verification')
                    receipt=dict(scheme=request['savePolicy'],requestHash=digest(request),callHash=digest(call),returnedHash=digest(returned),firstReadHash=digest(first),secondReadHash=digest(second),beforeDiskHash=disk,afterDiskHash=second['diskHash'],projectHandle=after['projectHandle'],projectPath=after['projectPath'],snapshot=digest(actual),scope='all current unsaved project contents',reopened=False)
                    self.publish('save-receipt.json',receipt)
                    disk=second['diskHash'];self.edits+=1
                    reader=property_data if accessor_edit or command=='create_property' else method_data if method_edit or command=='create_method' else implementation_target if command=='change' else object_data
                    if library:
                        saved_inventory=second['libraryEvidence']['inventory']
                        result_object=dict(changed=True,noOp=False,after=saved_inventory,referenceVersion=saved_inventory['configurationVersion'])
                        if clearing:result_object.update(cleared=True,buildApplicable=False,resolution=second['libraryEvidence']['resolution'],
                            targetImmediate=changed_ref,targetAfter=second['libraryEvidence']['target'],placeholderVersion=saved_inventory['placeholderConfigurationVersion'])
                        elif resolving:result_object.update(targetAfter=changed_ref,placeholderVersion=saved_inventory['placeholderConfigurationVersion'])
                        else:result_object['addedReference']=changed_ref
                    elif task_write:
                        result_object=saved_task_version(second['state'],args,task_order)
                        if task_create:
                            result_object.update(created_task_result(inventory,result_object['after'],oid,args,program,context['controller'],disk))
                        elif task_binding:
                            result_object['before']=inventory
                            result_object.update(changed_call_result(before,task_inventory(after,args,task_order),args,program,old_program,context['controller'],disk))
                    else:result_object=organization_result(second['state'],args,oid,moving,True,prior_structure) if organizing else reader(second['state'],oid,aid)
                    data.update(result_object,snapshot=digest(actual),residentVersion=resident_version(actual,disk),diskHash=disk,memoryModified=True,memoryEditsInSession=self.edits,persistedToProject=True,persistedToWorkingCopy=False,saved=True,saveCalls=1,saveReceipt=receipt,checkpoint=request['directory']+'/checkpoint.json')
                    if creating:
                        data.update(created=True,parentId=args['parentId'],name=args['name'],beforeSnapshot=args['expectedSnapshot'])
                        if command=='create_property':
                            data['getter']=property_data(second['state'],getter,aid)
                            if writable:data['setter']=property_data(second['state'],setter,aid)
                        if is_method or command=='create_property':data['beforeParentHash']=parent['contentHash']
                        if is_pou:
                            data.update(pouType=args['pouType'],pouTypeSource='native-pou-type-id-and-declaration-header')
                            if args['pouType']=='function':data['returnType']=args['returnType']
            elif command=='build':
                if args.get('targetKind','application')!='application' or args.get('expectedResidentVersion')!=version:raise Rejection('Build requires current memory version and actual Application')
                self.adapter.prepare_build(aid)
                support=getattr(self.adapter,'build_library_support',lambda:None)()
                self.publish('compiler-library-support-before.json',support)
                context=self.adapter.build_context(before)
                self.publish('build-context-before.json',context)
                self.publish('checkpoint.json',dict(request=request,state=before,diskHash=disk,residentVersion=version))
                again=self.adapter.snapshot();again_context=self.adapter.build_context(again)
                self.publish('predispatch.json',dict(state=again,diskHash=self.disk_hash(),buildContext=again_context))
                if build_state_view(again)!=build_state_view(before) or again_context!=context or self.disk_hash()!=disk:raise Rejection('Build state changed before dispatch')
                self.admission()
                if self.disk_hash()!=disk:raise Conflict('Disk changed at final build gate')
                self.publish('dispatch.json',dict(operationId=request['operationId'],requestId=request['requestId'],action='build-application',applicationId=aid,inputResidentVersion=version,sourceVersion=build_source_version(before,aid)))
                dispatched=True
                def final_build_gate():
                    current=self.adapter.snapshot();current_context=self.adapter.build_context(current)
                    self.publish('build-input.json',dict(state=current,diskHash=self.disk_hash(),buildContext=current_context))
                    if build_state_view(current)!=build_state_view(before) or current_context!=context:raise Conflict('Memory changed immediately before native build')
                    self.admission()
                    if self.disk_hash()!=disk:raise Conflict('Disk changed at native build call')
                compiled=self.adapter.compile_application(aid,self.publish,final_build_gate)
                after=self.adapter.snapshot();self.publish('build-after-state.json',dict(state=after,diskHash=self.disk_hash()))
                post=self.adapter.build_context(after)
                self.publish('after.json',dict(state=after,diskHash=self.disk_hash(),buildContext=post))
                support_after=getattr(self.adapter,'build_library_support',lambda:None)()
                self.publish('compiler-library-support-after.json',support_after)
                check=build_conservation(before,after,context,post,aid,support)
                if check.get('compilerAddedDirectLibraries') and digest(support_after)!=digest(support):raise ValueError('Compiler library implementation changed during build')
                counts=checked_diagnostics(compiled,aid)
                if self.disk_hash()!=disk:raise ValueError('Disk changed during memory build')
                actual=dependencies(after)
                self.publish('verification.json',check)
                data.update(counts,completed=True,diagnosticsComplete=True,diagnostics=compiled['diagnostics'],targetKind='application',
                    compileCalls=1,buildEvidenceScope='resident-memory',buildInputResidentVersion=version,
                    builtSourceVersion=build_source_version(before,aid),buildConservation=check,compilerResultHash=digest(compiled),
                    snapshot=digest(actual),residentVersion=digest(dict(dependencies=actual,diskHash=disk)),
                    persistedToProject=False,persistedToWorkingCopy=False)
            elif self.disk_hash()!=disk:raise Conflict('Disk changed during read')
            self.previous_disk=disk
            return dict(contractVersion='1.0.0',operationId=request['operationId'],status='succeeded',summary=u'当前工程已完成一次保存并保持打开；保存包含当前工程全部未保存内容' if data['saved'] else u'当前内存编译已完成；检查buildPassed及诊断，未保存或关闭' if command=='build' else u'只读或无修改请求完成；未保存、未编译、未关闭',data=data)
        except Exception as error:
            detail=dict(type=type(error).__name__,message=text_type(error),traceback=traceback.format_exc(),dispatched=dispatched,phase=phase)
            ownership=getattr(self.adapter,'last_ownership',None)
            if isinstance(ownership,dict) and ownership.get('publicationError') is not None:
                self.secondary.append(dict(stage='ownership-publication',error=copy.deepcopy(ownership['publicationError'])))
            recoverable=isinstance(error,Rejection) and not dispatched
            if not recoverable:self.poison=detail
            if request.get('command')=='build':
                try:self.publish('build-failure.json',dict(firstError=detail,partial=getattr(self.adapter,'compile_progress',None)))
                except Exception as secondary:self.secondary.append(dict(type=type(secondary).__name__,message=text_type(secondary),traceback=traceback.format_exc()));recoverable=False;self.poison=detail
            try:self.publish('first-error.json',detail)
            except Exception as secondary:self.secondary.append(dict(type=type(secondary).__name__,message=text_type(secondary),traceback=traceback.format_exc()));recoverable=False;self.poison=detail
            return dict(contractVersion='1.0.0',operationId=request['operationId'],status='unknown' if dispatched or not isinstance(error,Conflict) else 'conflict',summary=u'本次未派发；后续新指令可重新读取' if recoverable else u'已停止此常驻会话；保留现场，不重试或恢复性保存',error=dict(code='RESIDENT_UNCONFIRMED' if dispatched else 'RESIDENT_PRECONDITION',message=text_type(error)),data=dict(firstError=detail,secondaryErrors=self.secondary,recoverableRejection=recoverable,saveCalls=save_attempts,saveOutcome='unconfirmed' if save_attempts else 'not-attempted',reopened=False,closed=False,**({'saved':False} if not save_attempts else {})))
