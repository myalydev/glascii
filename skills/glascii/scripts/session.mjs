// Optional one-shot receiver. Only the specified loopback preview may submit a material.
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { settingsPair } from '../assets/tuner.mjs'

const [, , preview, file] = process.argv
const url = new URL(preview)
if (!['http:', 'https:'].includes(url.protocol) ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
  throw Error('Pass the exact local preview origin, e.g. http://127.0.0.1:5173')
}
const asset = name => readFileSync(new URL('../assets/'+name,import.meta.url),'utf8')
const source = asset('tuner.mjs')
const range = asset('range.mjs')
const client = `
export async function saveSettings(settings, mode) {
  const response = await fetch(new URL('./apply',import.meta.url), {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...settingsPair(settings),mode}), credentials:'omit',
    signal:AbortSignal.timeout(8000)
  })
  if (!response.ok) throw Error('No settings saved ('+response.status+')')
}
`
let saved = false
const server = createServer(async (req,res)=>{
  const end = (code,body='')=>{
    res.writeHead(code)
    res.end(body)
  }
  if (req.headers.host!=='127.0.0.1:'+server.address()?.port || req.headers.origin!==url.origin) {
    return end(403)
  }
  res.setHeader('Access-Control-Allow-Origin',url.origin)
  res.setHeader('Cache-Control','no-store')
  if(req.url==='/tuner.mjs' && req.method==='GET'){
    res.setHeader('Content-Type','text/javascript; charset=utf-8')
    return end(200,source+client)
  }
  if(req.url==='/range.mjs' && req.method==='GET'){
    res.setHeader('Content-Type','text/javascript; charset=utf-8')
    return end(200,range)
  }
  if(req.url!=='/apply')return end(404)
  if(req.method==='OPTIONS'){
    res.setHeader('Access-Control-Allow-Methods','POST')
    res.setHeader('Access-Control-Allow-Headers','Content-Type')
    return end(204)
  }
  if(req.method!=='POST'||req.headers['content-type']!=='application/json')return end(400)
  let json
  try{
    let body=''
    for await(const chunk of req){
      body+=chunk
      if(body.length>8192)return end(413)
    }
    const sent=JSON.parse(body)
    // mode is the theme on screen when the person pressed Apply.
    const mode=['light','dark'].includes(sent.mode)?{mode:sent.mode}:{}
    json=JSON.stringify({...settingsPair(sent),...mode},null,2)+'\n'
  }catch{return end(400)}
  if(saved)return end(409)
  try{
    if(file)writeFileSync(file,json,{flag:'wx',mode:0o600})
  }catch(error){
    console.error('Use a new writable output filename.',error.code)
    return end(409)
  }
  saved=true
  console.log(json)
  end(204)
  server.close()
})
server.listen(0,'127.0.0.1',()=>{
  console.log('http://127.0.0.1:'+server.address().port+'/tuner.mjs')
})
setTimeout(()=>server.close(), 60*60*1000).unref()
