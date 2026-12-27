// Synthetic Windows process fixture. No network, provider SDKs or credentials.
// Built only under a temporary home by scripts/pi-process.cjs.
using System;
using System.IO;
using System.Text;
using System.Reflection;

class OfflinePiFixture {
  const string Model="deepseek-v4.1-flash";
  const string Session="ses_fixture";
  const string Cloud="task_123456789abcdef";
  const string Claude="session_abcdefghijklmnop";
  const string Tokens="{\"input\":12,\"output\":7,\"reasoning\":3,\"cache\":{\"read\":2,\"write\":1}}";
  const string Identity="{\"providerID\":\"opencode-go\",\"id\":\""+Model+"\"}";
  static int Reply(string mode,string body,int exit=0) {
    var home=Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
    File.WriteAllText(Path.Combine(home,mode+"-"+Guid.NewGuid().ToString("N")+".event"),mode);
    // Only pi-process opts in. Leave login, status and metadata calls
    // untouched so the real workers can reach their dispatch points.
    if ((mode=="codex" || mode=="claude" || mode=="ds") && File.Exists(Path.Combine(home,"hold"))) {
      var clock=System.Diagnostics.Stopwatch.StartNew();
      while (!File.Exists(Path.Combine(home,"release"))) {
        if (clock.ElapsedMilliseconds>35000) return 95;
        System.Threading.Thread.Sleep(25);
      }
    }
    Console.WriteLine(body);
    return exit;
  }
  static bool Has(string[] args,string key,string value) {
    int pos=Array.IndexOf(args,key);
    return pos>=0 && pos+1<args.Length && args[pos+1]==value;
  }
  static int Main(string[] args) {
    Console.OutputEncoding=new UTF8Encoding(false);
    Console.InputEncoding=new UTF8Encoding(false);
    if (args.Length==0 || Environment.GetEnvironmentVariable("PI_FIXTURE_PRIVATE")!=null ||
        Environment.GetEnvironmentVariable("OPENAI_API_KEY")!=null) return 99;
    string line=String.Join(" ",args);
    if (line=="login status") return Reply("login","Logged in using ChatGPT");
    if (line=="auth status --json") return Reply("auth",
      "{\"loggedIn\":true,\"authMethod\":\"claude.ai\",\"apiProvider\":\"firstParty\",\"subscriptionType\":\"pro\"}");
    if (line=="--version") return Reply("version","opencode v2.6.7");
    if (line=="models --standalone") return Reply("catalog","opencode-go/"+Model+"\nopencode-go/kimi-k3.2-flash");
    if (line=="cloud status "+Cloud) return Reply("status","[READY] fixture");
    if (line=="cloud diff "+Cloud+" --attempt 1") return Reply("diff","SYNTHETIC_DIFF");
    var prior=Path.Combine(Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location),"continued-metadata.json");
    if (line=="session export --standalone --sanitize "+Session && File.Exists(prior))
      return Reply("metadata",File.ReadAllText(prior,Encoding.UTF8));
    if (line=="session export --standalone --sanitize ses_desk")
      return Reply("metadata","{\"info\":{\"id\":\"ses_desk\",\"model\":"+Identity.Replace(Model,"kimi-k3.2-flash")+"},\"messages\":["
        +"{\"type\":\"assistant\",\"finish\":\"stop\",\"tokens\":"+Tokens+",\"model\":"+Identity.Replace(Model,"kimi-k3.2-flash")+"}]}");
    if (line=="session export --standalone --sanitize "+Session)
      return Reply("metadata","{\"info\":{\"id\":\""+Session+"\",\"model\":"+Identity+"},\"messages\":["
        +"{\"type\":\"assistant\",\"finish\":\"stop\",\"tokens\":"+Tokens+",\"model\":"+Identity+"}]}");
    string text=Console.In.ReadToEnd();
    var home=Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
    var packet=Path.Combine(home,"lead-packet.jsonl");
    if (File.Exists(Path.Combine(home,"slot-enabled"))) {
      string slot=Has(args,"--env","fixtureA")?"A":Has(args,"--env","fixtureB")?"B":null;
      if (args[0]=="cloud" && args[1]=="exec" && slot!=null && Has(args,"--branch","test")) {
        var id=Guid.NewGuid().ToString("N");
        File.WriteAllText(Path.Combine(home,slot+"-"+id+".received"),text,new UTF8Encoding(false));
        return Reply("codex","https://chatgpt.com/codex/tasks/task_"+id);
      }
      bool tri=Has(args,"--model","opencode-go/kimi-k3.2-flash#high");
      if (args[0]=="run" && (tri||Has(args,"--model","opencode-go/"+Model+"#low"))) {
        File.WriteAllText(Path.Combine(home,(tri?"desk-high":"work-low")+".received"),text,new UTF8Encoding(false));
        if (text=="stop-test") {
          File.WriteAllText(Path.Combine(home,"blocking"),"started");
          System.Threading.Thread.Sleep(12000);
          File.WriteAllText(Path.Combine(home,"escaped"),"continued");
        }
        return Reply("slot",File.ReadAllText(Path.Combine(home,tri?"classification.jsonl":"lead-packet.jsonl"),Encoding.UTF8).Replace(Session,tri?"ses_desk":Session));
      }
    }
    if (args[0]=="cloud" && args[1]=="exec" && Has(args,"--env","fixture") &&
        Has(args,"--branch","test") && args[args.Length-1]=="-" && File.Exists(packet)) {
      var id=Guid.NewGuid().ToString("N");
      File.WriteAllText(Path.Combine(home,id+".lead-input"),text,new UTF8Encoding(false));
      return Reply("codex","https://chatgpt.com/codex/tasks/task_"+id);
    }
    if (args[0]=="run" && Has(args,"--model","opencode-go/"+Model) && File.Exists(packet)) {
      File.WriteAllText(Path.Combine(home,Guid.NewGuid().ToString("N")+".lead-input"),text,new UTF8Encoding(false));
      return Reply("ds",File.ReadAllText(packet,Encoding.UTF8),File.Exists(Path.Combine(home,"fail-after-packet"))?1:0);
    }
    if (text!="SYNTHETIC\n\u6838\u5bf9" || line.Contains("SYNTHETIC")) return 98;
    if (args[0]=="cloud" && args[1]=="exec" && Has(args,"--env","fixture") && Has(args,"--branch","test") &&
        Has(args,"--attempts","1") && args[args.Length-1]=="-")
      return Reply("codex","https://chatgpt.com/codex/tasks/"+Cloud);
    if (Has(args,"--cloud",Claude) && Has(args,"--model","opus") && Has(args,"--effort","medium"))
      return Reply("claude","{\"ok\":true,\"session_id\":\""+Claude+"\"}");
    if (args[0]=="run" && Has(args,"--model","opencode-go/"+Model) && Has(args,"--agent","summon-text") &&
        Array.IndexOf(args,"--standalone")>=0 && Array.IndexOf(args,"--archived")>=0) {
      string path=Path.Combine(Environment.GetEnvironmentVariable("XDG_CONFIG_HOME"),"opencode","opencode.json");
      if (!File.Exists(path) || !File.ReadAllText(path).Contains("\"steps\":1")) return 97;
      string start="{\"sessionID\":\""+Session+"\",\"type\":\"";
      return Reply("ds",start+"step_start\"}\n"+start+"text\",\"part\":{\"text\":\"DS_OK_42\"}}\n"
        +start+"step_finish\",\"part\":{\"reason\":\"stop\",\"tokens\":"+Tokens+"}}");
    }
    return 96;
  }
}
