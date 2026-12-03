# -*- coding: utf-8 -*-
"""Synthetic public objects exercising the production resident write/save path."""
import hashlib
import unittest
import test_resident_autosave as saved

f = saved.f


class InitializerCases(unittest.TestCase):
    def setUp(self):
        self.fx = saved.SaveCases('test_two_changes_keep_one_project_open')
        self.fx.setUp()
        self.item = self.fx.fixture.item

    def configure_member(self):
        self.configure(True)
        self.item.textual_declaration.text = (u'VAR_GLOBAL\r\n (* 中文 😀 7 *)\r\n'
            u' Copy : ST_Config := (Count := 7);\r Config2 : ST_Config := (Count := (* 7 *) 7, Ready := TRUE, Delay := T#5s);\nEND_VAR')
        self.dut = type(self.item)(f.OTHER, 'ST_Config', f.c.STRUCT,
            decl='TYPE ST_Config : STRUCT Count : DINT; Ready : BOOL; Delay : TIME; END_STRUCT END_TYPE')
        self.fx.adapter.project.get_children(False)[0].children.append(self.dut)
        return self.dut

    def test_member_type_bound_to_native_object_before_write(self):
        self.configure_member()
        dut = self.fx.call('read', objectId=f.OTHER)['data']
        read = self.fx.call('read', objectId=f.OBJ)['data']
        raw = read['declaration']
        pos = raw.index('7, Ready')
        expected = raw[:pos] + '-17' + raw[pos+1:]
        patch = dict(start=len(raw[:pos].encode('utf-16-le'))//2, before='7', after='-17',
                     declarationHash=hashlib.sha256(expected.encode('utf-8')).hexdigest())
        args = dict(action='set-member-initializer', objectId=f.OBJ, name='Config2', memberName='Count',
                    expectedOldInitializer='7', initializer='-17', typeObjectId=f.OTHER, expectedTypeHash=dut['contentHash'],
                    expectedHash=read['contentHash'], expectedSnapshot=read['snapshot'], expectedDiskHash=read['diskHash'],
                    expectedResidentVersion=read['residentVersion'], literalPatch=patch)
        for wrong in [dict(typeObjectId=f.OBJ),dict(expectedTypeHash='0'*64),dict(memberName='Missing'),
                      dict(memberName='Ready'),dict(expectedOldInitializer='8')]:
            result = self.fx.call('set_initializer', **dict(args, **wrong))
            self.assertEqual(result['status'], 'conflict', result)
        self.assertEqual(self.fx.saves, 0)
        self.assertEqual(self.fx.adapter.attempts['replace'], 0)
        result = self.fx.call('set_initializer', **args)
        self.assertEqual(result['status'], 'succeeded', result)
        self.assertEqual(self.item.textual_declaration.text, expected)
        self.assertEqual(self.fx.saves, 1)

    def test_member_insertion_checks_fragment_anchor_and_field_type(self):
        self.configure_member()
        dut = self.fx.call('read', objectId=f.OTHER)['data']
        read = self.fx.call('read', objectId=f.OBJ)['data']
        raw = read['declaration']
        pos = raw.index(');', raw.index('Copy :'))
        start = len(raw[:pos].encode('utf-16-le')) // 2
        added = ', Ready := FALSE'
        expected = raw[:pos] + added + raw[pos:]
        patch = dict(start=start, before='', after=added,
                     declarationHash=hashlib.sha256(expected.encode('utf-8')).hexdigest())
        args = dict(action='add-member-initializer', objectId=f.OBJ, name='Copy', memberName='ready',
                    initializer='FALSE', typeObjectId=f.OTHER, expectedTypeHash=dut['contentHash'],
                    expectedHash=read['contentHash'], expectedSnapshot=read['snapshot'], expectedDiskHash=read['diskHash'],
                    expectedResidentVersion=read['residentVersion'], literalPatch=patch)
        for wrong in [dict(start=start-1), dict(before='7'), dict(after=', Delay := FALSE'),
                      dict(after=', Ready := TRUE'), dict(after=added+', Count := 2')]:
            result = self.fx.call('set_initializer', **dict(args, literalPatch=dict(patch, **wrong)))
            self.assertEqual(result['status'], 'conflict', result)
        for wrong in [dict(expectedOldInitializer='FALSE'), dict(expectedTypeHash='0'*64),
                      dict(initializer='9', literalPatch=dict(patch, after=', Ready := 9'))]:
            result = self.fx.call('set_initializer', **dict(args, **wrong))
            self.assertEqual(result['status'], 'conflict', result)
        self.assertEqual(self.fx.adapter.attempts['replace'], 0)
        self.assertEqual(self.fx.saves, 0)
        result = self.fx.call('set_initializer', **args)
        self.assertEqual(result['status'], 'succeeded', result)
        self.assertEqual(self.item.textual_declaration.text, expected)
        self.assertEqual(self.fx.adapter.attempts['replace'], 1)
        self.assertEqual(self.fx.saves, 1)

    def configure(self, gvl):
        header = 'PROGRAM Logic\r\nVAR'
        if gvl:
            self.item.type = 'ffbfa93a-b94d-45fc-a329-229860183b1d'
            self.item.has_textual_implementation = False
            header = 'VAR_GLOBAL'
        self.item.textual_declaration.text = header + u'\r\n (* 中文 😀 *)\r\n A : BOOL := FALSE;\r\n B : DINT := 17;\r\n C : TIME := T#5s;\r\nEND_VAR'

    def edit(self, name, old, new, alter=None):
        r = self.fx.call('read', objectId=f.OBJ)['data']
        raw = r['declaration']
        index = raw.index(old)
        expected = raw[:index] + new + raw[index+len(old):]
        patch = dict(start=len(raw[:index].encode('utf-16-le'))//2, before=old, after=new,
                     declarationHash=hashlib.sha256(expected.encode('utf-8')).hexdigest())
        args = dict(action='set-initializer', objectId=f.OBJ, name=name, initializer=new, literalPatch=patch,
                    expectedHash=r['contentHash'], expectedSnapshot=r['snapshot'], expectedDiskHash=r['diskHash'],
                    expectedResidentVersion=r['residentVersion'])
        if alter:
            alter(args)
        result = self.fx.call('set_initializer', **args)
        return result, expected

    def exercise(self, gvl):
        self.configure(gvl)
        impl = self.item.textual_implementation.text
        for name, old, new in [('A','FALSE','TRUE'), ('B','17','-2147483648'), ('C','T#5s','T#60000ms')]:
            result, expected = self.edit(name, old, new)
            self.assertEqual(result['status'], 'succeeded', result)
            self.assertEqual(self.item.textual_declaration.text, expected)
            self.assertEqual(self.item.textual_implementation.text, impl)
            self.assertEqual(result['data']['saveCalls'], 1)
            self.assertEqual(result['data']['compileCalls'], 0)
            self.assertFalse(result['data']['closed'])
        self.assertTrue(self.edit('A','TRUE','TRUE')[0]['data']['noOp'])
        self.assertEqual(self.fx.saves, 3)
        self.assertEqual(self.fx.fixture.projects.opens, 1)

    def test_type_and_initializer_verified_before_single_native_write(self):
        self.configure(False)
        middle=u' (* 中文 😀 *)\r\n :=\r '
        raw=self.item.textual_declaration.text.replace('B : DINT := 17','B : dint'+middle+'17')
        self.item.textual_declaration.text=raw
        r=self.fx.call('read',objectId=f.OBJ)['data']
        def offset(token): return len(raw[:raw.index(token)].encode('utf-16-le'))//2
        expected=raw.replace('dint'+middle+'17','TIME'+middle+'T#4s')
        patch=dict(typeStart=offset('dint'), start=offset('17'), before='17', after='T#4s',
                   declarationHash=hashlib.sha256(expected.encode('utf-8')).hexdigest())
        args=dict(action='set-type',name='B',type='TIME',initializer='T#4s',objectId=f.OBJ,
                  expectedOldType='DINT',expectedOldInitializer='17',expectedHash=r['contentHash'],
                  expectedSnapshot=r['snapshot'],expectedDiskHash=r['diskHash'],expectedResidentVersion=r['residentVersion'])
        for wrong in [dict(typeStart=-1),dict(typeStart=offset('17')),dict(typeStart=offset(u'\U0001f600')+1),dict(typeStart=0),
                      dict(start=0),dict(declarationHash='0'*64)]:
            result=self.fx.call('set_initializer',literalPatch=dict(patch,**wrong),**args)
            self.assertEqual(result['status'],'conflict',result)
        for wrong in [dict(expectedOldType='TIME'),dict(section='VAR_INPUT'),dict(expectedOldInitializer='19'),dict(type='BOOL')]:
            result=self.fx.call('set_initializer',literalPatch=patch,**dict(args,**wrong))
            self.assertEqual(result['status'],'conflict',result)
        self.assertEqual(self.fx.adapter.attempts['replace'],0)
        self.assertEqual(self.fx.saves,0)
        result=self.fx.call('set_initializer',literalPatch=patch,**args)
        self.assertEqual(result['status'],'succeeded',result)
        self.assertEqual(self.item.textual_declaration.text,expected)
        self.assertEqual(self.fx.adapter.attempts['replace'],1)
        self.assertEqual(self.fx.saves,1)

    def test_native_pou(self): self.exercise(False)
    def test_native_gvl(self): self.exercise(True)

    def add(self, name, declaration, literal, alter=None):
        r = self.fx.call('read', objectId=f.OBJ)['data']
        raw = r['declaration']
        start = raw.index(declaration) + len(declaration)
        self.assertEqual(raw[start], ';')
        insertion = ' := ' + literal
        expected = raw[:start] + insertion + raw[start:]
        patch = dict(start=len(raw[:start].encode('utf-16-le'))//2, before='', after=insertion,
                     declarationHash=hashlib.sha256(expected.encode('utf-8')).hexdigest())
        args = dict(action='add-initializer', name=name, initializer=literal, objectId=f.OBJ, literalPatch=patch,
                    expectedHash=r['contentHash'], expectedSnapshot=r['snapshot'], expectedDiskHash=r['diskHash'],
                    expectedResidentVersion=r['residentVersion'])
        if alter:
            alter(args)
        return self.fx.call('set_initializer', **args), expected

    def exercise_add(self, gvl):
        self.configure(gvl)
        tail = u' (* 中文 😀 ; *)\r\n  '
        decl = self.item.textual_declaration
        for old in [' := FALSE',' := 17',' := T#5s']:
            decl.text = decl.text.replace(old, tail)
        implementation = self.item.textual_implementation.text
        for name, typ, value in [('A','BOOL','TRUE'), ('B','DINT','2147483647'), ('C','TIME','T#8s')]:
            r, expected = self.add(name, name+' : '+typ+tail, value)
            self.assertEqual(r['status'], 'succeeded', r)
            self.assertEqual(decl.text, expected)
            self.assertEqual(self.item.textual_implementation.text, implementation)
            self.assertEqual(r['data']['saveCalls'], 1)
            self.assertEqual(r['data']['compileCalls'], 0)
            self.assertFalse(r['data']['closed'])
        self.assertEqual(self.fx.saves, 3)

    def test_native_add_pou(self): self.exercise_add(False)
    def test_native_add_gvl(self): self.exercise_add(True)

    def insert_variable(self, name, typ, value, alter=None):
        r = self.fx.call('read', objectId=f.OBJ)['data']
        raw = r['declaration']
        pos = raw.rindex('END_VAR')
        added = ' ' + name + ' : ' + typ + ' := ' + value + ';\r\n'
        expected = raw[:pos] + added + raw[pos:]
        args = dict(action='add', name=name, type=typ, initializer=value, objectId=f.OBJ,
                    expectedHash=r['contentHash'], expectedResidentVersion=r['residentVersion'],
                    expectedSnapshot=r['snapshot'], expectedDiskHash=r['diskHash'],
                    literalPatch=dict(start=len(raw[:pos].encode('utf-16-le'))//2, before='', after=added,
                                      declarationHash=hashlib.sha256(expected.encode('utf8')).hexdigest()))
        if alter:
            alter(args)
        return self.fx.call('set_initializer', **args), expected

    def test_fb_interface_set_requires_matching_old_literal(self):
        self.configure(False)
        decl = self.item.textual_declaration
        decl.text = decl.text.replace('PROGRAM Logic\r\nVAR', 'FUNCTION_BLOCK Logic\r\nVAR_INPUT')
        for options in [dict(section='VAR_INPUT'), dict(section='VAR_INPUT', expectedOldInitializer='TRUE'),
                        dict(section='VAR_IN_OUT', expectedOldInitializer='FALSE')]:
            result, _ = self.edit('A','FALSE','TRUE',lambda a: a.update(options))
            self.assertEqual(result['status'], 'conflict', result)
        self.assertEqual(self.fx.saves, 0)
        self.assertEqual(self.fx.adapter.attempts['replace'], 0)
        result, expected = self.edit('A','FALSE','TRUE',lambda a: a.update(section='VAR_INPUT', expectedOldInitializer='FALSE'))
        self.assertEqual(result['status'], 'succeeded', result)
        self.assertEqual(decl.text, expected)
        self.assertEqual(self.fx.saves, 1)

    def test_native_new_scalar_rows(self):
        for gvl in (False, True):
            self.configure(gvl)
            for name, typ, value in [('FreshFlag','BOOL','TRUE'),('FreshCount','DINT','2147483647'),('FreshDelay','TIME','T#8s')]:
                result, expected = self.insert_variable(name,typ,value)
                self.assertEqual(result['status'],'succeeded',result)
                self.assertEqual(self.item.textual_declaration.text,expected)
                self.assertEqual(result['data']['saveCalls'],1)
        self.assertEqual(self.fx.saves,6)

    def test_native_new_scalar_refuses_wrong_line_or_arguments(self):
        self.configure(False)
        for patch in [dict(start=0),dict(start=99999),dict(before='A'),dict(after=' Bad : BOOL := TRUE;\n'),
                      dict(after=' Bad : BOOL := TRUE;\r\n More : BOOL;\r\n'),dict(declarationHash='0'*64)]:
            r,_=self.insert_variable('Bad','BOOL','TRUE',lambda a:a['literalPatch'].update(patch))
            self.assertEqual(r['status'],'conflict',r)
        for changes in [dict(section='VAR_INPUT'),dict(type='REAL'),dict(name='IF'),dict(initializer='2'),
                        dict(initializer='TRUE;\r\n X : BOOL'),dict(expectedOldInitializer='')]:
            r,_=self.insert_variable('Bad','BOOL','TRUE',lambda a:a.update(changes))
            self.assertEqual(r['status'],'conflict',r)
        self.assertEqual(self.fx.adapter.attempts['replace'],0)
        self.assertEqual(self.fx.saves,0)

    def test_add_rejects_wrong_span_value_or_result_before_dispatch(self):
        self.configure(True)
        decl = self.item.textual_declaration
        decl.text = decl.text.replace(' := FALSE','')
        for patch in [dict(start=0),dict(start=-1),dict(start=9999),dict(before='FALSE'),dict(after='TRUE'),dict(declarationHash='0'*64)]:
            r,_ = self.add('A','A : BOOL','TRUE',lambda a: a['literalPatch'].update(patch))
            self.assertEqual(r['status'], 'conflict', r)
        r,_ = self.add('A','A : BOOL','TRUE',lambda a: a.update(expectedOldInitializer=''))
        self.assertEqual(r['status'], 'conflict', r)
        self.assertEqual(self.fx.adapter.attempts['replace'], 0)
        self.assertEqual(self.fx.saves, 0)

    def test_wrong_native_target_versions_or_span_never_write(self):
        self.configure(True)
        for key in ['expectedHash','expectedSnapshot','expectedDiskHash','expectedResidentVersion']:
            result,_ = self.edit('A','FALSE','TRUE', lambda a: a.update({key:'f'*64}))
            self.assertEqual(result['status'], 'conflict', result)
        for patch in [dict(start=0),dict(declarationHash='0'*64),dict(after='17')]:
            result,_ = self.edit('A','FALSE','TRUE', lambda a: a['literalPatch'].update(patch))
            self.assertEqual(result['status'], 'conflict', result)
        self.assertEqual(self.fx.adapter.attempts['replace'], 0)
        self.assertEqual(self.fx.saves, 0)

    def test_partial_replace_keeps_first_exception_and_freezes(self):
        self.configure(False)
        def partial(value):
            self.item.textual_declaration.text = value
            raise ValueError('partial declaration write')
        self.item.textual_declaration.replace = partial
        self.fx.fail_publish = 'first-error.json'
        result,_ = self.edit('A','FALSE','TRUE')
        self.assertEqual(result['status'], 'unknown')
        self.assertEqual(result['data']['firstError']['message'], 'partial declaration write')
        self.assertEqual(len(result['data']['secondaryErrors']), 1)
        self.assertRaises(f.c.Conflict, self.fx.call, 'read', objectId=f.OBJ)
        self.assertEqual(self.fx.saves, 0)

    def test_gvl_requires_root_identity_and_declaration_only_evidence(self):
        self.configure(True)
        state = self.fx.adapter.snapshot()
        for mutation in [dict(parentId=None), dict(path=['other','Logic']), dict(implementation=''), dict(embeddedObjectTypes=[f.c.ST])]:
            changed = dict(state, nodes=dict(state['nodes']))
            changed['nodes'][f.OBJ] = dict(state['nodes'][f.OBJ], **mutation)
            self.assertRaises(f.c.Rejection, f.c.object_data, changed, f.OBJ, f.APP)
