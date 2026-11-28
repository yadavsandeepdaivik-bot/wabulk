const express=require("express"),fs=require("fs"),crypto=require("crypto"),QR=require("qrcode"),pino=require("pino");
const {default:makeWASocket,useMultiFileAuthState,DisconnectReason,fetchLatestBaileysVersion}=require("@whiskeysockets/baileys");
const PASS=process.env.ADMIN_PASSWORD||"admin123",AUTH=process.env.AUTH_DIR||"./auth",CC=process.env.COUNTRY_CODE||"91",PORT=process.env.PORT||3000;
const SECRET=process.env.SECRET||PASS,tok=crypto.createHmac("sha256",SECRET).update("ok").digest("hex");
let sock,qr="",me="",wa="connecting";
const job={running:false,total:0,idx:0,sent:0,failed:0,log:[]},day={d:"",n:0};
async function connect(){
  const {state,saveCreds}=await useMultiFileAuthState(AUTH),{version}=await fetchLatestBaileysVersion();
  sock=makeWASocket({auth:state,version,logger:pino({level:"silent"}),browser:["Bulk Sender","Chrome","1.0"]});
  sock.ev.on("creds.update",saveCreds);
  sock.ev.on("connection.update",async u=>{
    if(u.qr){qr=await QR.toDataURL(u.qr);wa="qr"}
    if(u.connection==="open"){qr="";wa="connected";me=sock.user.id.split(":")[0].split("@")[0]}
    if(u.connection==="close"){wa="connecting";me="";
      if(u.lastDisconnect?.error?.output?.statusCode===DisconnectReason.loggedOut)fs.rmSync(AUTH,{recursive:true,force:true});
      setTimeout(connect,2000)}
  });
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),today=()=>new Date().toISOString().slice(0,10);
const norm=v=>{let d=String(v).replace(/\D/g,"");return d.length===10?CC+d:d};
async function run(rows,text,min,max,cap){
  Object.assign(job,{running:true,total:rows.length,idx:0,sent:0,failed:0,log:[]});
  for(;job.idx<rows.length&&job.running;job.idx++){
    const [num,name]=rows[job.idx];
    if(day.d!==today())Object.assign(day,{d:today(),n:0});
    if(day.n>=cap){job.log.push("Daily limit reached. Stopped.");break}
    try{
      if(wa!=="connected")throw new Error("WhatsApp not connected");
      const r=await sock.onWhatsApp(num);if(!r?.[0]?.exists)throw new Error("not on WhatsApp");
      await sock.sendMessage(r[0].jid,{text:text.replace(/\{\{\s*name\s*\}\}/gi,name||"")});
      job.sent++;day.n++;job.log.push("sent "+num);
    }catch(e){job.failed++;job.log.push("failed "+num+": "+e.message)}
    job.log=job.log.slice(-200);
    if(job.idx<rows.length-1&&job.running)await sleep((min+Math.random()*(max-min))*1000);
  }
  job.running=false;
}
const app=express();app.use(express.json({limit:"2mb"}));
app.get("/health",(q,s)=>s.send("ok"));
app.post("/api/login",(q,s)=>{if(q.body.password!==PASS)return s.status(401).json({error:"Wrong password"});
  s.setHeader("Set-Cookie","t="+tok+"; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000"+(q.secure||q.headers["x-forwarded-proto"]==="https"?"; Secure":""));s.json({ok:1})});
app.use("/api",(q,s,n)=>/(^|;\s*)t=([0-9a-f]+)/.test(q.headers.cookie||"")&&RegExp.$2===tok?n():s.status(401).json({error:"login"}));
app.get("/api/status",(q,s)=>s.json({wa,qr,me,job,today:day.d===today()?day.n:0}));
app.post("/api/start",(q,s)=>{
  if(job.running)return s.status(400).json({error:"Already running"});
  if(wa!=="connected")return s.status(400).json({error:"Connect WhatsApp first"});
  const seen=new Set(),rows=String(q.body.numbers||"").split(/\r?\n/).map(l=>l.split(/[,;\t]/)).map(([a,b])=>[norm(a||""),(b||"").trim()]).filter(([n])=>n.length>=10&&!seen.has(n)&&seen.add(n));
  const text=String(q.body.text||"").trim();if(!rows.length||!text)return s.status(400).json({error:"Add numbers and a message"});
  const min=Math.max(5,+q.body.min||10),max=Math.max(min+1,+q.body.max||25),cap=Math.max(1,+q.body.cap||100);
  run(rows,text,min,max,cap);s.json({ok:1,count:rows.length});
});
app.post("/api/stop",(q,s)=>{job.running=false;s.json({ok:1})});
app.post("/api/unlink",async(q,s)=>{job.running=false;try{await sock.logout()}catch(e){}s.json({ok:1})});
app.use(express.static(__dirname+"/public"));
app.listen(PORT,"0.0.0.0",()=>{console.log("Listening on "+PORT);connect()});
