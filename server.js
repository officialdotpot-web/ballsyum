import express from 'express';
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';

const app = express();
const origin = process.env.ALLOWED_ORIGIN || 'https://officialdotpot-web.github.io';
const port = Number(process.env.PORT) || 3000;
let connections = 0;

app.use((req,res,next) => {
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.get('/', (_req,res) => res.type('text').send('LIVE demo bridge is running. Check /api/health.'));
app.get('/api/health', (_req,res) => res.json({ service:'tiktok-live-demo', ok:true, version:'fresh-1', activeConnections:connections }));
app.get('/api/live', (req,res) => {
  const name = String(req.query.username || '').trim().replace(/^@/, '');
  console.log('[live] request received; username format valid:', /^[A-Za-z0-9._]{2,24}$/.test(name));
  if (!/^[A-Za-z0-9._]{2,24}$/.test(name)) return res.status(400).json({error:'Invalid username'});
  if (connections >= 3) return res.status(503).json({error:'Too many active connections'});
  connections++;
  res.writeHead(200, {'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
  res.flushHeaders();
  let closed = false;
  const send = (type,data) => { if (!closed) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`); };
  const client = new TikTokLiveConnection(name, {enableExtendedGiftInfo:true});
  const keepalive = setInterval(() => {if(!closed) res.write(': keepalive\n\n')}, 15000);
  const close = () => { if (closed) return; closed=true; connections--; clearInterval(keepalive); console.log('[live] browser disconnected'); try { client.disconnect(); } catch {} };
  req.on('close',close);
  client.on(WebcastEvent.CHAT, event => {
    const sender = String(event.user?.displayId || event.user?.uniqueId || '');
    const comment = String(event.content || event.comment || '');
    console.log('[live] chat event received');
    send('chat',{sender,comment});
  });
  client.on(WebcastEvent.GIFT, event => {
    const sender=String(event.user?.displayId || event.user?.uniqueId || '');
    const giftName=String(event.giftDetails?.giftName || event.extendedGiftInfo?.name || event.gift?.name || '');
    const values={'finger heart':5000,'doughnut':7500,'donut':7500,'hand heart':25000,'money gun':100000,'swan':200000,'galaxy':500000,'whale diving':1000000};
    const giftType=Number(event.giftDetails?.giftType ?? event.giftType ?? 0);
    if(giftType===1 && !event.repeatEnd) return;
    const amount=values[giftName.toLowerCase()];
    console.log('[live] gift event received; recognized:',!!amount);
    if(amount && sender) send('gift',{sender,senderDisplay:sender,name:giftName,amount,count:Number(event.repeatCount)||1,isStreak:giftType===1,repeatEnded:!!event.repeatEnd});
  });
  client.on(ControlEvent.ERROR, event => { console.error('[live] connector error:',event?.info || event?.exception?.message || 'unknown'); send('status',{message:'LIVE connection error. See Render logs.'}); });
  send('status',{message:'Connecting to TikTok LIVE…'});
  client.connect().then(() => {
    if(closed){try{client.disconnect()}catch{};return}
    console.log('[live] connected successfully');
    send('connected',{message:'Connected to LIVE'});
  }).catch(error => {
    console.error('[live] connect failed:', error?.message || 'unknown');
    send('failed',{message:'Could not connect to LIVE. Check Render logs for the cause.'});
    res.end(); close();
  });
});
app.listen(port,'0.0.0.0',()=>console.log(`[server] demo bridge running on port ${port}`));
