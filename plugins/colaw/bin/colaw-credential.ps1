# colaw-credential.ps1 - store/check/read/delete the colaw password in Windows Credential Manager (Generic).
# ASCII only on purpose: Windows PowerShell 5.1 reads BOM-less UTF-8 scripts as ANSI.
#   powershell -NoProfile -ExecutionPolicy Bypass -File colaw-credential.ps1 set|check|get|delete <account>
#   set   : password from stdin (bin/colaw) or hidden prompt, saved as target "colaw-login:<account>"
#   check : exit 0 if present, 1 if not (never prints the value)
#   get   : writes the password to stdout. Only lib/creds.mjs calls this; do not run it by hand.
#   delete: removes it
param([string]$Op, [string]$Account)
$ErrorActionPreference = 'Stop'
if (-not $Op -or -not $Account -or $Account -notmatch '^[A-Za-z0-9][A-Za-z0-9_.@+-]{0,63}$') { Write-Error 'usage: colaw-credential.ps1 set|check|get|delete <account>'; exit 2 }
$Target = "colaw-login:$Account"

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class ColawCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public int Flags; public int Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
    public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredReadW(string target, int type, int flags, out IntPtr cred);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredWriteW(ref CREDENTIAL cred, int flags);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredDeleteW(string target, int type, int flags);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr cred);
  const int GENERIC = 1; const int PERSIST_LOCAL_MACHINE = 2;
  public static string Read(string target) {
    IntPtr p; if (!CredReadW(target, GENERIC, 0, out p)) return null;
    try { var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
          return c.CredentialBlobSize == 0 ? "" : Marshal.PtrToStringUni(c.CredentialBlob, c.CredentialBlobSize / 2); }
    finally { CredFree(p); }
  }
  public static bool Write(string target, string user, string secret) {
    var bytes = Encoding.Unicode.GetBytes(secret);
    var c = new CREDENTIAL { Type = GENERIC, TargetName = target, UserName = user, Persist = PERSIST_LOCAL_MACHINE, CredentialBlobSize = bytes.Length };
    c.CredentialBlob = Marshal.AllocHGlobal(bytes.Length);
    try { Marshal.Copy(bytes, 0, c.CredentialBlob, bytes.Length); return CredWriteW(ref c, 0); }
    finally { Marshal.FreeHGlobal(c.CredentialBlob); }
  }
  public static bool Delete(string target) { return CredDeleteW(target, GENERIC, 0); }
}
'@

switch ($Op) {
  'set' {
    if ([Console]::IsInputRedirected) {
      # bin/colaw prompts in Korean and pipes the password on stdin.
      $plain = [Console]::In.ReadLine()
    } else {
      $s = Read-Host -AsSecureString "colaw.co.kr ($Account) password"
      $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
      try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
    }
    if (-not $plain) { Write-Error 'empty password, not saved'; exit 1 }
    if ([ColawCred]::Write($Target, $Account, $plain)) { Write-Output "saved: $Target" } else { Write-Error 'save failed'; exit 1 }
  }
  'check' { if ($null -ne [ColawCred]::Read($Target)) { exit 0 } else { exit 1 } }
  'get' { $v = [ColawCred]::Read($Target); if ($null -eq $v) { exit 1 }; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); [Console]::Out.Write($v) }
  'delete' { if ([ColawCred]::Delete($Target)) { Write-Output "deleted: $Target" } else { exit 1 } }
  default { Write-Error "unknown op: $Op"; exit 2 }
}
