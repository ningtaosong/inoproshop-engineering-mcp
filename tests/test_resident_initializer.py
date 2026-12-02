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

    def test_native_pou(self): self.exercise(False)
    def test_native_gvl(self): self.exercise(True)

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
