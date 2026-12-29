using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;
using System.Collections.Generic;
// This broker only pins NTFS names and owns the process tree. It is not a security sandbox.
class Broker {
 [DllImport("kernel32",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern SafeFileHandle CreateFile(string p,uint a,uint share,IntPtr sa,uint mode,uint flags,IntPtr template);
 [DllImport("kernel32",CharSet=CharSet.Unicode)] static extern bool CreateDirectory(string p,IntPtr sa);
 [DllImport("kernel32")] static extern IntPtr CreateJobObject(IntPtr sa,IntPtr name);
 [DllImport("kernel32")] static extern bool SetInformationJobObject(IntPtr j,int k,IntPtr b,int n);
 [DllImport("kernel32")] static extern bool AssignProcessToJobObject(IntPtr j,IntPtr h);
 [DllImport("kernel32")] static extern bool QueryInformationJobObject(IntPtr j,int k,IntPtr b,int n,IntPtr ret);
 static List<IDisposable> held=new List<IDisposable>();
 static void Guard(bool b){if(!b)throw new InvalidOperationException();}
 static void Pin(string p,bool fresh=false){
  if(fresh) Guard(CreateDirectory(p,IntPtr.Zero));
  var h=CreateFile(p,128,3,IntPtr.Zero,3,0x02200000,IntPtr.Zero);
  Guard(!h.IsInvalid); held.Add(h);
  Guard((File.GetAttributes(p)&(FileAttributes.ReparsePoint|FileAttributes.Directory))==FileAttributes.Directory);
 }
 static void LockFile(string p){
  Guard((File.GetAttributes(p)&FileAttributes.ReparsePoint)==0);
  held.Add(File.Open(p,FileMode.Open,FileAccess.Read,FileShare.Read));
 }
 static string Read(){var s=Console.ReadLine();Guard(s!=null);return s;}
 static void Signal(string s){Console.WriteLine("!"+s);Console.Out.Flush();}
 [STAThread] static void Main(string[] args){
  try{if(args.Length==0)Pick(true);else if(args.Length==1&&args[0]=="--file")Pick(false);else Run(args);}catch(Exception ex){Signal("failed "+ex.GetType().Name+" "+ex.HResult);Environment.ExitCode=101;}
 }
 static void Run(string[] args){
  var job=CreateJobObject(IntPtr.Zero,IntPtr.Zero);
  var mem=Marshal.AllocHGlobal(144);
  Marshal.Copy(new byte[144],0,mem,144);Marshal.WriteInt32(mem,16,0x2000);
  Guard(IntPtr.Size==8&&SetInformationJobObject(job,9,mem,144)&&AssignProcessToJobObject(job,Process.GetCurrentProcess().Handle));
  var root=Path.GetFullPath(args[0]);
  var list=new Stack<string>();
  for(var d=new DirectoryInfo(root);d.Parent!=null;d=d.Parent)list.Push(d.FullName);
  foreach(var p in list) Pin(p);

  if(args[1]=="run"){
   var si=new ProcessStartInfo(args[2],args[3]){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true};
   var p=Process.Start(si);p.StandardInput.Close();
   var watch=new Thread(()=>{Console.ReadLine();Environment.Exit(125);});watch.IsBackground=true;watch.Start();
   p.WaitForExit();Environment.Exit(p.ExitCode);return;
  }
  var dest=Path.Combine(root,args[2]); Guard(Path.GetFileName(dest)==args[2]);
  var temp=Path.Combine(root,".summon-"+Guid.NewGuid().ToString("N"));
  var del=args[1]=="delete";
  if(!del){
   using(var t=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
    Console.OpenStandardInput().CopyTo(t);t.Flush(true);
   }
  }
  try{
   if(args[3]=="new"){Guard(!del);File.Move(temp,dest);return;}
   Guard((File.GetAttributes(dest)&(FileAttributes.ReparsePoint|FileAttributes.ReadOnly))==0);
   using(var f=File.Open(dest,FileMode.Open,FileAccess.Read,FileShare.Delete)){
    Info i;Guard(GetFileInformationByHandle(f.SafeFileHandle,out i)&&i.links==1);
    using(var sha=System.Security.Cryptography.SHA256.Create()){
     Guard(BitConverter.ToString(sha.ComputeHash(f)).Replace("-","").ToLowerInvariant()==args[3]);
    }
    if(del)File.Delete(dest);else File.Replace(temp,dest,null);
   }
  }finally{if(File.Exists(temp))File.Delete(temp);}
 }
 [StructLayout(LayoutKind.Sequential)] struct Info{
  public uint attr,c0,c1,a0,a1,w0,w1,serial,hi,lo,links,idx1,idx0;
 }
 [DllImport("kernel32")]static extern bool GetFileInformationByHandle(SafeFileHandle f,out Info info);
 // The standard Explorer dialog, owned by the window the person clicked in.
 // Prints one path, or nothing when it is cancelled.
 [DllImport("user32")] static extern IntPtr GetForegroundWindow();
 static void Pick(bool folder){
  var d=(IFileOpenDialog)new FileOpenDialog();
  uint o;d.GetOptions(out o);
  // FORCEFILESYSTEM, PATHMUSTEXIST, NOCHANGEDIR, DONTADDTORECENT
  d.SetOptions(o|0x40u|0x800u|0x8u|0x02000000u|(folder?0x20u:0x1000u));
  if(d.Show(GetForegroundWindow())!=0)return;
  IShellItem item;d.GetResult(out item);
  string path;item.GetDisplayName(0x80058000u,out path);
  Console.OutputEncoding=new System.Text.UTF8Encoding(false);Console.Write(path);
 }
 [ComImport,Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog{}
 [ComImport,Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface IShellItem{
  void BindToHandler(IntPtr c,ref Guid h,ref Guid i,out IntPtr v);void GetParent(out IShellItem i);
  void GetDisplayName(uint form,[MarshalAs(UnmanagedType.LPWStr)] out string name);
 }
 // Methods up to GetResult, in vtable order.
 [ComImport,Guid("d57c7288-d4ad-4768-be02-9d969532d960"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface IFileOpenDialog{
  [PreserveSig] int Show(IntPtr owner);
  void SetFileTypes(uint n,IntPtr f);void SetFileTypeIndex(uint i);void GetFileTypeIndex(out uint i);
  void Advise(IntPtr e,out uint c);void Unadvise(uint c);
  void SetOptions(uint o);void GetOptions(out uint o);
  void SetDefaultFolder(IShellItem i);void SetFolder(IShellItem i);void GetFolder(out IShellItem i);
  void GetCurrentSelection(out IShellItem i);
  void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string s);void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string s);
  void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string s);void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
  void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetResult(out IShellItem i);
 }
}
