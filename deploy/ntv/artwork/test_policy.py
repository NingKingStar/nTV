"""Offline synthetic fixtures for the private cache and compatibility policy."""
import os, tempfile, time, json
from pathlib import Path
from cache_policy import classify, compatibility, manage_cache, read, sha

def check_candidate():
 meta={'image':'img','data':'data','worker':'js','program':'py'}
 assert compatibility(meta,'img','data','js','js','py')==[]
 assert compatibility(meta,'new','new-data','js','invalid','new-launcher')==['image_changed','data_mount_changed','worker_changed','launcher_changed']
 with tempfile.TemporaryDirectory(prefix='ntv-synthetic-cache-') as name:
  d=Path(name);now=time.time()
  def insert(label,n,days=40):
   data=(label.encode()*n)[:n];digest=sha(data);idx=sha(('record-'+label).encode())
   for path,blob in [(d/(digest+'.webp'),data),(d/(idx+'.json'),json.dumps({'id':digest}).encode())]:
    path.write_bytes(blob);os.utime(path,(now-days*86400,now-days*86400))
   return {'key':idx,'id':digest}
  kept=insert('seed',1000);present=insert('active',1200);fresh=insert('fresh',1500,2);expired=insert('older',9000,60)
  dup=d/(sha(b'alias')+'.json');dup.write_bytes(json.dumps({'id':fresh['id']}).encode());os.utime(dup,(now-55*86400,now-55*86400))
  unknown=d/'other.dat';unknown.write_bytes(b'test')
  active=[{'title':'demo','year':'2024','kind':'movie','cover_url':'/api/home-hero/image/'+present['id']}]
  def snap():return sorted((p.name,sha(read(p))) for p in d.iterdir())
  orig=snap()
  assert not manage_cache(d,active,[kept],now,execute=True)['records'] and orig==snap()
  preview=manage_cache(d,active,[kept],now,high=5000,low=3900)
  assert preview['images']==1 and orig==snap()
  real=manage_cache(d,active,[kept],now,high=5000,low=3900,execute=True)
  assert real==preview and real['remaining']<real['initial'] and not real['blocked']
  assert all((d/(v['id']+'.webp')).is_file() and (d/(v['key']+'.json')).is_file() for v in (kept,present,fresh))
  assert not (d/(expired['id']+'.webp')).exists() and unknown.read_bytes()==b'test'
  orig=snap();assert manage_cache(d,active,[kept],now,high=1000,low=900,execute=True)['blocked'] and orig==snap()
  bad=d/(sha(b'broken')+'.json');bad.write_bytes(b'{');orig=snap()
  assert manage_cache(d,active,[kept],now,high=1000,low=900,execute=True)['blocked'] and orig==snap()
  print('Cache simulation passed. Dry-run and apply match. Synthetic bytes',real['initial'],'->',real['remaining'],'protected, active, shared, fresh and unrelated files retained. Bad index and exhaustion stopped safely.')
 print('Version gates passed: normal and four changed components.')

 status={'timer':True,'original':True,'result':'success','exit':'0','app':'running','version':True,'hashes':True,'freeMiB':4096,'cacheMiB':10,'reportAgeH':3,'partial':0,'cacheBlocked':False}
 assert classify(status)==[]
 for k,bad in [('timer',False),('result','failed'),('version',False),('hashes',False),('freeMiB',400),('cacheMiB',950),('partial',1),('reportAgeH',25),('cacheBlocked',True)]:
  assert classify({**status,k:bad})
 print('Health policy passed.')
if __name__=='__main__':
 check_candidate()
