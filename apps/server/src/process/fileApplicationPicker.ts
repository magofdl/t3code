export const macDefaultFileApplication = `
ObjC.import("AppKit");
function run(argv) {
  const file = $.NSURL.fileURLWithPath(argv[0]);
  const app = $.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL(file);
  if (!app.isNil()) return $.NSFileManager.defaultManager.displayNameAtPath(app.path).js;
}
`;

export function windowsDefaultFileApplication(pathLiteral: string) {
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
using System.Text;
public static class FileAssociation {
  [DllImport("shlwapi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
  static extern int AssocQueryStringW(uint flags, uint query, string assoc, string extra, StringBuilder output, ref uint length);
  public static string Name(string extension) {
    const uint ASSOCF_INIT_IGNOREUNKNOWN = 0x400, ASSOCSTR_FRIENDLYAPPNAME = 4;
    var name = new StringBuilder(512);
    uint length = (uint)name.Capacity;
    return AssocQueryStringW(ASSOCF_INIT_IGNOREUNKNOWN, ASSOCSTR_FRIENDLYAPPNAME, extension, "open", name, ref length) == 0 ? name.ToString() : null;
  }
}
'@
$extension = [IO.Path]::GetExtension(${pathLiteral})
if ($extension) { [FileAssociation]::Name($extension) }
`;
}

// Launch Services knows the handlers for the actual file, including document types without extensions.
export const macFileApplicationPicker = `
ObjC.import("AppKit");
function chooseApp(file, apps) {
  const ui = Application.currentApplication();
  ui.includeStandardAdditions = true;
  if (!apps.length) {
    try {
      return ui.chooseFile({
        withPrompt: file.lastPathComponent.js,
        defaultLocation: Path("/Applications"),
        ofType: ["com.apple.application-bundle"]
      }).toString();
    } catch (error) {
      if (error.errorNumber === -128) return;
      throw error;
    }
  }
  const names = apps.map(app => $.NSFileManager.defaultManager.displayNameAtPath(app.path).js);
  const labels = names.map((name, i) =>
    names.indexOf(name) === names.lastIndexOf(name) ? name : apps[i].path.js
  );
  const choice = ui.chooseFromList(labels, {
    withTitle: file.lastPathComponent.js, withPrompt: "", defaultItems: [labels[0]]
  });
  if (choice !== false) return apps[labels.indexOf(choice[0])].path.js;
}
function run(argv) {
  const file = $.NSURL.fileURLWithPath(argv[1]);
  const workspace = $.NSWorkspace.sharedWorkspace;
  if (argv[0] === "default" && !workspace.URLForApplicationToOpenURL(file).isNil()) {
    if (!workspace.openURL(file)) throw new Error("Unable to open file.");
    return;
  }
  const app = chooseApp(file, workspace.URLsForApplicationsToOpenURL(file).js);
  if (!app) return;
  const task = $.NSTask.alloc.init;
  task.launchPath = "/usr/bin/open";
  task.arguments = ["-a", app, "--", argv[1]];
  task.launch;
  task.waitUntilExit;
  if (task.terminationStatus !== 0) throw new Error("Unable to open file.");
}
`;

// Without IGNOREUNKNOWN, the shell can launch OpenWith.exe and report success
// while its dialog is still pending. Keep that choice inside SHOpenWithDialog.
const tryDefaultApplication = `
if ([FilePicker]::HasAssociation($file)) {
  try {
    Invoke-Item -LiteralPath $file
    return
  } catch {
    $code = $_.Exception.GetBaseException().NativeErrorCode
    if ($code -eq 1223) { return } # ERROR_CANCELLED
    if ($code -ne 1155) { throw } # ERROR_NO_ASSOCIATION
  }
}
`;

export function windowsFileApplicationPicker(pathLiteral: string, mode: "default" | "choose") {
  return `
$ErrorActionPreference = 'Stop'
$file = ${pathLiteral}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FilePicker {
  [DllImport("shlwapi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
  static extern int AssocQueryStringW(uint flags, uint query, string assoc, string extra, IntPtr output, ref uint length);
  public static bool HasAssociation(string path) {
    const uint ASSOCF_INIT_IGNOREUNKNOWN = 0x400, ASSOCSTR_PROGID = 20;
    string extension = System.IO.Path.GetExtension(path);
    if (extension.Length == 0) return false;
    uint length = 0;
    int result = AssocQueryStringW(ASSOCF_INIT_IGNOREUNKNOWN, ASSOCSTR_PROGID, extension, null, IntPtr.Zero, ref length);
    return result >= 0 && length > 0;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct OPENASINFO { public string file; public string cls; public uint flags; }
  [DllImport("shell32.dll", ExactSpelling = true)]
  static extern int SHOpenWithDialog(IntPtr parent, ref OPENASINFO info);
  public static void Show(string path) {
    const uint OAIF_EXEC = 4;
    var info = new OPENASINFO { file = path, flags = OAIF_EXEC };
    int result = SHOpenWithDialog(IntPtr.Zero, ref info);
    if (result != unchecked((int)0x800704C7)) Marshal.ThrowExceptionForHR(result);
  }
}
'@
${mode === "default" ? tryDefaultApplication : ""}
[FilePicker]::Show($file)
`;
}
