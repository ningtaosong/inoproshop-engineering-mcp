# -*- coding: utf-8 -*-
import copy
import unittest
from test_resident_core import APP, OBJ, OTHER, c
import test_resident_method as methods
from test_resident_property_get import PROP, GET, SET

FOLDER='80000000-0000-4000-8000-000000000001'
PROJECT='90000000-0000-4000-8000-000000000001'
MID='80000000-0000-4000-8000-000000000002'

class OrganizationCases(unittest.TestCase):
    def setUp(self):
        self.base=methods.MethodCases('test_create_edit_read_and_noop')
        self.base.setUp()
        self.native=self.base.n;self.call=self.base.call;self.moves=0;self.factories=0;self.captures=0
        self.fault=None
        self.nodes=self.native.state['nodes']
        parent=self.nodes[OBJ]
        def child(key,pid,kind,name,d,i):
            self.nodes[key]=dict(parent,objectId=key,parentId=pid,path=self.nodes[pid]['path']+[name],nativeTypeId=kind,
                declaration=d,implementation=i,embeddedObjectTypes=[] if i is None else [c.ST])
        child(MID,OBJ,c.METHOD,'Run','METHOD PUBLIC Run : DINT','Run := 1;')
        child(PROP,OBJ,c.PROPERTY,'Count','PROPERTY PUBLIC Count : DINT',None)
        for oid,name in [(GET,'Get'),(SET,'Set')]:
            child(oid,PROP,c.ACCESSOR,name,'VAR\r\nEND_VAR',u'// 中文 😀 '+name)
        def capture(state,args,disk):
            self.captures+=1
            adapter=c.NativeProjectAdapter(None,'test.project',None,None)
            adapter.node_order=[APP,OBJ,MID,PROP,GET,SET,OTHER]+([FOLDER] if FOLDER in self.nodes else [])
            adapter.objects=dict((key,type('Item',(object,),dict(is_device=False))()) for key in self.nodes)
            return adapter.structure(state,args,disk)
        self.native.structure=capture
        def create(aid,name):
            self.factories+=1
            child(FOLDER,aid,c.FOLDER,name,None,None)
            self.nodes[FOLDER]['isFolder']=self.fault!='wrong-folder'
            if self.fault=='create-throw':raise IOError('Factory failed after adding a folder')
        def move(oid,pid):
            self.moves+=1
            old=self.nodes[oid]['path'];new=self.nodes[pid]['path']+[old[-1]]
            for n in self.nodes.values():
                if n['path'][:len(old)]==old:n['path']=new+n['path'][len(old):]
            self.nodes[oid]['parentId']=pid
            if self.fault=='throw':raise IOError('move threw after mutation')
            if self.fault=='other':self.nodes[OTHER]['implementation']='unexpected'
            if self.fault=='child':self.nodes[GET]['embeddedObjectTypes']=[]
            if self.fault=='calls':self.nodes[OTHER]['calls'].reverse()
        self.native.create_folder=create;self.native.move_object=move

    def args(self):
        return dict(projectId=PROJECT,expectedStructureVersion=c.organization_view(self.native.state,PROJECT,APP)['version'],
            expectedResidentVersion=self.call('inspect')['data']['residentVersion'],expectedDiskHash=self.base.f.disk)

    def create(self):
        return self.call('create_folder',dict(self.args(),parentId=APP,name='Blocks'))

    def move(self,**changes):
        a=dict(self.args(),objectId=OBJ,sourceParentId=self.nodes[OBJ]['parentId'],targetParentId=FOLDER)
        a.update(changes)
        return self.call('move_object',a)

    def page(self,offset=0,limit=2,cap=100,**extra):
        return self.call('structure',dict(projectId=PROJECT,offset=offset,limit=limit,maxNodes=cap,**extra))

    def test_pages_are_bound_to_one_capture_and_complete_organization(self):
        a=self.page()['data']
        self.assertNotEqual(a['version'],a['organizationVersions'][APP])
        b=self.page(2,expectedVersion=a['version'])['data']
        self.assertEqual(b['readOrigin']['inventoryOperationId'],a['readOrigin']['inventoryOperationId'])
        self.assertEqual([n['objectId'] for n in b['nodes']],[MID,PROP])
        self.assertEqual(self.captures,1)
        self.assertEqual(self.page(999,expectedVersion=a['version'])['status'],'conflict')
        self.assertEqual(self.page(2,cap=10,expectedVersion=a['version'])['status'],'conflict')
        truncated=self.page(cap=2)['data']
        self.assertTrue(truncated['scope']['truncated']);self.assertEqual(truncated['organizationVersions'],{})
        self.nodes[OBJ]['implementation']+='// changed'
        self.assertEqual(self.page(2,expectedVersion=a['version'])['status'],'conflict')
        self.assertEqual(self.native.saves,0)

    def test_native_tree_depth_and_unreadable_device_flag_exclude_write_version(self):
        adapter=c.NativeProjectAdapter(None,'test.project',None,None)
        class Unavailable(object):
            @property
            def is_device(self):raise ValueError('No native device flag')
        adapter.node_order=[APP];adapter.objects={APP:Unavailable()}
        state=copy.deepcopy(self.native.state);state['nodes']={APP:state['nodes'][APP]}
        args=dict(projectId=PROJECT,maxNodes=200)
        partial=adapter.structure(state,args,'a'*64)
        self.assertTrue(partial['scope']['treeComplete']);self.assertFalse(partial['scope']['coverageComplete'])
        self.assertEqual(partial['organizationVersions'],{})
        pid=APP
        for index in range(130):
            oid='70000000-0000-4000-8000-%012d'%index
            state['nodes'][oid]=dict(state['nodes'][APP],objectId=oid,parentId=pid,path=state['nodes'][pid]['path']+['Child'])
            adapter.node_order.append(oid);adapter.objects[oid]=Unavailable();pid=oid
        deep=adapter.structure(state,args,'a'*64)
        self.assertEqual(len(deep['nodes']),129);self.assertTrue(deep['scope']['truncated'])
        self.assertEqual(deep['scope']['enumerationFailures'][0]['stage'],'depth-limit')
        self.assertFalse(any(n['childrenRead'] for n in deep['nodes']));self.assertEqual(deep['organizationVersions'],{})

    def test_program_and_function_round_trip_preserves_raw_text(self):
        for kind in ('PROGRAM','FUNCTION'):
            self.setUp();n=self.nodes[OTHER]
            n['declaration']=u'(* 中文 😀 *)\r\n'+kind+' Keep'+(' : DINT' if kind=='FUNCTION' else '')+'\rVAR\nEND_VAR'
            original=copy.deepcopy(n);self.assertEqual(self.create()['status'],'succeeded')
            moved=self.move(objectId=OTHER);self.assertEqual(moved['status'],'succeeded',moved)
            self.assertEqual(moved['data']['object']['pouType'],kind.lower())
            if kind=='FUNCTION':self.assertEqual(moved['data']['object']['returnType'],'DINT')
            self.assertEqual(self.move(objectId=OTHER,sourceParentId=FOLDER,targetParentId=APP)['status'],'succeeded')
            self.assertEqual(n,original)

    def test_move_with_children_both_directions_and_same_position(self):
        original=copy.deepcopy(self.nodes);created=self.create();self.assertEqual(created['status'],'succeeded',created)
        moved=self.move();self.assertEqual(moved['status'],'succeeded',moved)
        self.assertEqual((moved['data']['object']['parentId'],moved['data']['object']['pouType']),(FOLDER,'function_block'))
        for key in (OBJ,MID,PROP,GET,SET):
            obj=self.call('read',dict(objectId=key))['data']
            self.assertEqual(obj['path'],['Application','Blocks']+original[key]['path'][1:])
            self.assertEqual(obj['declaration'],original[key]['declaration'])
        again=self.move();self.assertTrue(again['data']['noOp'])
        self.assertNotIn('dispatch.json',self.base.f.records)
        self.assertEqual((self.moves,self.native.saves),(1,2))
        self.assertEqual(self.move(targetParentId=APP)['status'],'succeeded')
        self.assertEqual(dict((k,self.nodes[k]) for k in original),original)
        self.assertEqual((self.moves,self.factories,self.native.saves),(2,1,3))

    def test_folder_source_edits_keep_other_nodes_and_root_only_operations(self):
        self.assertEqual(self.create()['status'],'succeeded');self.assertEqual(self.move()['status'],'succeeded')
        for key in (OBJ,MID,GET,SET):
            before=copy.deepcopy(self.nodes);r=self.call('read',dict(objectId=key))['data']
            a=dict(objectId=key,expectedHash=r['contentHash'],expectedResidentVersion=r['residentVersion'],
                declaration=r['declaration'],implementation=r['implementation']+u'\r\n// 修改 😀')
            if key!=OBJ:a.update(objectType=r['objectType'],parentId=r['parentId'])
            if key in (GET,SET):a.update(fbId=OBJ,expectedPropertyHash=r['propertyContentHash'],expectedAccessorVersion=r['accessorVersion'],expectedSnapshot=r['snapshot'],expectedDiskHash=r['diskHash'])
            result=self.call('change',a);self.assertEqual(result['status'],'succeeded',result)
            self.assertEqual(result['data']['saveCalls'],1)
            before[key]['implementation']=a['implementation'];self.assertEqual(self.nodes,before)
        self.assertRaises(c.Rejection,c.object_data,self.native.state,OBJ,APP)
        self.assertRaises(c.Rejection,c.method_parent,self.native.state,OBJ,APP)
        self.assertEqual(self.move(targetParentId=APP)['status'],'succeeded')
        self.assertRaises(c.Rejection,c.implementation_target,self.native.state,OBJ,APP)

    def test_stale_parent_collision_and_permissions_have_no_mutation(self):
        self.assertEqual(self.create()['status'],'succeeded')
        for patch in (dict(expectedStructureVersion='1'*64),dict(expectedDiskHash='1'*64),
            dict(sourceParentId=FOLDER),dict(targetParentId=PROP),dict(objectId=GET)):
            self.assertEqual(self.move(**patch)['status'],'conflict')
        self.assertEqual(self.create()['status'],'conflict')
        self.base.fault='child-permission'
        self.assertEqual(self.move()['status'],'conflict')
        self.assertEqual((self.moves,self.factories,self.native.saves),(0,1,1))

    def test_post_dispatch_uncertainty_never_saves_or_rolls_back(self):
        for failure in ('wrong-folder','create-throw','throw','other','child','calls'):
            self.setUp()
            if failure in ('wrong-folder','create-throw'):
                self.fault=failure;r=self.create();saves=0
            else:
                self.assertEqual(self.create()['status'],'succeeded')
                self.nodes[OTHER]['calls']=[['first',''],['second','']]
                self.fault=failure;r=self.move();saves=1
            self.assertEqual(r['status'],'unknown',r);self.assertEqual(r['data']['saveCalls'],0)
            self.assertEqual(self.native.saves,saves)
            self.assertIsNotNone(self.base.f.session.poison)

if __name__=='__main__':unittest.main()
