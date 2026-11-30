# -*- coding: utf-8 -*-
"""Production ResidentSession and NativeProjectAdapter; synthetic public objects, no IDE."""
import copy,unittest,io,json,os
import test_resident_autosave as saved
f=saved.f
c=f.c

class StructCases(unittest.TestCase):
    def setUp(self):
        self.fx=saved.SaveCases('test_two_changes_keep_one_project_open');self.fx.setUp()
        self.item=self.fx.fixture.item
        self.item.name='ST_Config';self.item.type=c.STRUCT
        self.item.has_textual_implementation=False;self.item.embedded_object_types=[]
        self.item.textual_declaration.text=u'TYPE ST_Config :\r\nSTRUCT\r\n    Count : DINT := 7; // 中文 😀\r\nEND_STRUCT\r\nEND_TYPE'
        self.read=self.fx.call('read',objectId=f.OBJ)
        self.assertEqual(self.read['status'],'succeeded',self.read)
    def add(self,**change):
        r=self.read['data']
        args=dict(objectId=f.OBJ,action='add-struct-field',name='Ready',type='BOOL',expectedHash=r['contentHash'],expectedResidentVersion=r['residentVersion'],expectedSnapshot=r['snapshot'],expectedDiskHash=r['diskHash'])
        args.update(change)
        return self.fx.call('add_struct_field',**args)
    def test_three_types_exact_raw_insertion_same_handle(self):
        original=self.item.textual_declaration.text
        for kind in ('BOOL','DINT','TIME'):
            self.read=self.fx.call('read',objectId=f.OBJ)
            result=self.add(name='Added'+kind,type=kind)
            self.assertEqual(result['status'],'succeeded',result)
            original=original.replace('END_STRUCT','    Added'+kind+' : '+kind+';\r\nEND_STRUCT')
            self.assertEqual(self.item.textual_declaration.text,original)
            self.assertEqual(result['data']['saveCalls'],1);self.assertFalse(result['data']['reopened'])
            self.assertEqual(result['data']['compileCalls'],0)
        self.assertEqual(self.fx.fixture.projects.opens,1);self.assertEqual(self.fx.saves,3)
    def test_inline_comments_preserved(self):
        self.item.textual_declaration.text=u'TYPE ST_Config : STRUCT (*中文*) Count : DINT := 7; END_STRUCT END_TYPE'
        self.read=self.fx.call('read',objectId=f.OBJ);original=self.item.textual_declaration.text
        result=self.add();self.assertEqual(result['status'],'succeeded',result)
        self.assertEqual(self.item.textual_declaration.text,original.replace('END_STRUCT',' Ready : BOOL; END_STRUCT'))
    def test_shared_js_plan_matches_python_and_utf16(self):
        with io.open(os.path.join(os.path.dirname(__file__),'fixtures','resident-struct-cases.json'),encoding='utf8') as stream:rows=json.load(stream)
        for row in rows:
            obj=dict(objectType='structure',declaration=row['source'],path=['Application','ST_Config'])
            actual,insertion=c.plan_struct_field(obj,dict(action='add-struct-field',name=row['name'],type=row['type']))
            self.assertEqual(actual,row['expected']);self.assertEqual(insertion,row['insertion'])
    def test_non_target_same_spelling_source_preserved(self):
        other=type(self.item)('30000000-0000-4000-8000-000000000001','Other',c.POU,decl='PROGRAM Other',impl=u'Ready := 7; // 同名')
        self.fx.adapter.project.get_children(False)[0].children.append(other)
        self.read=self.fx.call('read',objectId=f.OBJ);before=self.fx.adapter.snapshot()
        result=self.add();self.assertEqual(result['status'],'succeeded',result)
        after=self.fx.adapter.snapshot();before['nodes'][f.OBJ]['declaration']=after['nodes'][f.OBJ]['declaration']
        self.assertEqual(before,after)
    def test_stale_versions_zero_write_save(self):
        for key in ('expectedHash','expectedResidentVersion','expectedSnapshot','expectedDiskHash'):
            result=self.add(**{key:'f'*64});self.assertEqual(result['status'],'conflict',result)
        self.assertEqual(self.fx.adapter.attempts['replace'],0);self.assertEqual(self.fx.saves,0);self.assertEqual(self.fx.disk,'a'*64)
    def test_duplicate_and_unsupported_requests_zero_write_save(self):
        for args in (dict(name='Count'),dict(name='cOuNt'),dict(name='ST_Config'),dict(name='FOR'),dict(name='TO_BOOL'),dict(type='REAL'),dict(initializer='TRUE'),dict(section='VAR_INPUT'),dict(declaration='bad')):
            result=self.add(**args);self.assertEqual(result['status'],'conflict',result)
        self.assertEqual(self.fx.adapter.attempts['replace'],0);self.assertEqual(self.fx.saves,0)
    def test_incomplete_or_special_structure_not_read_as_supported(self):
        for body in ('','A,B : DINT;','A : ARRAY[0..2] OF BOOL;','A : INT;','A AT %IX0.0 : BOOL;','A : BOOL; a : TIME;','A : BOOL := 1;','A : TIME := T#61s;','A : BOOL','A : BOOL; (* unclosed','A : STRUCT B : BOOL; END_STRUCT;'):
            self.item.textual_declaration.text='TYPE ST_Config : STRUCT '+body+' END_STRUCT END_TYPE'
            result=self.fx.call('read',objectId=f.OBJ);self.assertEqual(result['status'],'conflict',result)
        self.assertEqual(self.fx.adapter.attempts['replace'],0);self.assertEqual(self.fx.saves,0)
    def test_generic_declaration_change_not_permitted(self):
        r=self.read['data'];result=self.fx.call('change',objectId=f.OBJ,declaration=r['declaration'],implementation='',expectedHash=r['contentHash'],expectedResidentVersion=r['residentVersion'])
        self.assertEqual(result['status'],'conflict');self.assertEqual(self.fx.adapter.attempts['replace'],0);self.assertEqual(self.fx.saves,0)
    def test_partial_native_replace_preserves_first_error(self):
        def fail(value):
            self.item.textual_declaration.text=value
            raise ValueError('first native declaration exception')
        self.item.textual_declaration.replace=fail;self.fx.fail_publish='first-error.json'
        result=self.add();self.assertEqual(result['status'],'unknown');self.assertIn('first native declaration exception',result['data']['firstError']['message'])
        self.assertEqual(len(result['data']['secondaryErrors']),1);self.assertEqual(self.fx.saves,0)
        self.assertRaises(c.Conflict,self.add);self.assertIn('Ready : BOOL;',self.item.textual_declaration.text)
    def test_checkpoint_publication_zero_dispatch(self):
        self.fx.fail_publish='checkpoint.json';result=self.add();self.assertEqual(result['status'],'unknown');self.assertEqual(self.fx.adapter.attempts['replace'],0);self.assertEqual(self.fx.saves,0)
    def test_after_publication_stops_before_save(self):
        self.fx.fail_publish='after.json';result=self.add();self.assertEqual(result['status'],'unknown');self.assertEqual(self.fx.adapter.attempts['replace'],1);self.assertEqual(self.fx.saves,0);self.assertRaises(c.Conflict,self.add)
    def test_save_readback_unknown_no_retry(self):
        self.fx.fault='dirty';result=self.add();self.assertEqual(result['status'],'unknown');self.assertEqual(self.fx.saves,1);self.assertRaises(c.Conflict,self.add);self.assertEqual(self.fx.saves,1)
    def test_target_native_identity_change_zero_dispatch(self):
        self.item.type=c.POU;result=self.add();self.assertEqual(result['status'],'conflict');self.assertEqual(self.fx.adapter.attempts['replace'],0)
    def test_source_change_zero_dispatch(self):
        self.item.textual_declaration.text=self.item.textual_declaration.text.replace('7','8');result=self.add();self.assertEqual(result['status'],'conflict');self.assertEqual(self.fx.saves,0)

if __name__=='__main__':unittest.main()
