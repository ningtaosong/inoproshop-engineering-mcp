param(
    [Parameter(Mandatory)] [string]$DllDirectory,
    [Parameter(Mandatory)] [string]$LibraryDirectory
)

$ErrorActionPreference = 'Stop'
foreach ($assembly in 'Microsoft.Scripting', 'Microsoft.Dynamic', 'IronPython', 'IronPython.Modules') {
    [void][Reflection.Assembly]::LoadFrom((Join-Path $DllDirectory "$assembly.dll"))
}
$options = New-Object 'System.Collections.Generic.Dictionary[string,object]'
$options.Add('Frames', $true)
$options.Add('FullFrames', $true)
$engine = [IronPython.Hosting.Python]::CreateEngine($options)
$bridge = (Resolve-Path (Join-Path $PSScriptRoot '../bridge')).Path
$engine.SetSearchPaths([string[]]@($LibraryDirectory, $bridge, $PSScriptRoot))
$scope = $engine.CreateScope()
$scope.SetVariable('bridge', $bridge)
$engine.Execute(@'
import hashlib, os, sys, types, unittest
import resident_host

path = os.path.join(bridge, 'resident_core.py')
with open(path, 'rb') as stream:
    expected = hashlib.sha256(stream.read()).hexdigest()
core = resident_host.load_fixed(path, expected, 'inopro_resident_core')
module = types.ModuleType('resident_core')
module.__dict__.update(core)
sys.modules['resident_core'] = module

import test_resident_organization as organization
import test_resident_task_create as tasks
import test_resident_task_call_append as append
import test_resident_task_call_replace as replace
for imported in (organization.c, tasks.c, append.c, replace.c):
    assert imported.ResidentSession is core['ResidentSession']
    assert imported.NativeProjectAdapter is core['NativeProjectAdapter']
suite = unittest.TestSuite()
suite.addTest(organization.OrganizationCases('test_pages_are_bound_to_one_capture_and_complete_organization'))
suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(tasks.TaskCreateCases))
suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(append.TaskAppendCases))
suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(replace.TaskReplaceCases))
result = unittest.TextTestRunner(verbosity=2).run(suite)
if not result.wasSuccessful():
    raise AssertionError('Resident loader regression failed')
print('IronPython %s; core SHA-256 %s' % (sys.version, expected))
'@, $scope)
