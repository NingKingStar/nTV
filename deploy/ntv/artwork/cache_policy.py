"""Helpers for an optional, isolated nTV artwork worker on Linux.
Call manage_cache under an exclusive writer lock on a dedicated cache.
The default invocation only returns a plan. Supply all protected/live references.
"""
import hashlib, json, os, re, stat, time, unicodedata

def sha(b):
 return hashlib.sha256(b).hexdigest()

def read(p):
 guard(p.is_file() and not p.is_symlink() and 0<p.stat().st_size<=8388608)
 return p.read_bytes()
def fid(item):
 ref=item['cover_url']
 guard(re.fullmatch('/api/home-hero/image/[0-9a-f]{64}',ref))
 return ref.rsplit('/',1)[1]
def guard(ok):
 if not ok:raise RuntimeError('safety check failed')
def normalized(item):
 title=re.sub(r'\s+','',unicodedata.normalize('NFKC',item['title'])).lower()
 return [title,str(item['year']),item['kind']]
def cachekey(item):
 return sha(json.dumps(normalized(item),ensure_ascii=False,separators=(',',':')).encode())
def syncdir(folder):
 if os.name=='nt':return
 fd=os.open(folder,os.O_RDONLY|os.O_DIRECTORY)
 try:os.fsync(fd)
 finally:os.close(fd)

# Only maintain this worker's private cache. No writes to original media or backup directories.
def manage_cache(local,active,protected,now=None,high=896*1024**2,low=720*1024**2,execute=False):
 guard(bool(active) and protected is not None)
 guard(0<low<high and local.is_dir() and not local.is_symlink())
 now=time.time() if now is None else now
 entries=list(local.iterdir())
 total=sum(p.lstat().st_size for p in entries if not p.is_symlink() and p.is_file())
 stats={'initial':total,'remaining':total,'records':0,'images':0,'blocked':False}
 if total<high:return stats
 keep={cachekey(x) for x in active}
 keep.update(x['key'] for x in protected)
 active_ids={fid(x) for x in active}|{x['id'] for x in protected}
 refs={};candidate=[];plan=[]
 for p in entries:
  if not re.fullmatch(r'[a-f0-9]{64}\.json',p.name):continue
  if p.is_symlink() or not p.is_file() or p.lstat().st_nlink!=1:
   stats['blocked']=True;return stats
  try:
   value=json.loads(read(p));digest=value.get('id')
   if digest is not None:
    guard(bool(re.fullmatch('[a-f0-9]{64}',digest)))
    refs[digest]=refs.get(digest,0)+1
   else:guard(type(value['retryAfter']) in (int,float))
  except Exception:stats['blocked']=True;return stats
  if p.stem in keep or digest in active_ids or value.get('seed'):continue
  age=now-p.lstat().st_mtime
  if age<30*86400 or (not digest and value['retryAfter']/1000>now):continue
  candidate.append((p.lstat().st_mtime,p,digest))
 for _,p,digest in sorted(candidate):
  if stats['remaining']<=low:break
  image=None
  if digest:
   refs[digest]-=1
   if refs[digest]==0:
    image=local/(digest+'.webp')
    if (not image.is_file() or image.is_symlink() or image.lstat().st_nlink!=1 or
        now-image.lstat().st_mtime<30*86400 or sha(read(image))!=digest):
     refs[digest]+=1;continue
  for file,kind in [(p,'records'),(image,'images')]:
   if file is None:continue
   info=file.lstat()
   plan.append((file,info.st_ino,info.st_size,info.st_mtime_ns))
   stats[kind]+=1;stats['remaining']-=info.st_size
 if stats['remaining']>=high:stats['blocked']=True
 if execute:
  for p,ino,size,stamp in plan:
   info=p.lstat()
   guard(p.parent==local and stat.S_ISREG(info.st_mode) and info.st_nlink==1 and (info.st_ino,info.st_size,info.st_mtime_ns)==(ino,size,stamp))
  for p,ino,size,stamp in plan:
   info=p.lstat()
   guard((info.st_ino,info.st_size,info.st_mtime_ns)==(ino,size,stamp))
   p.unlink()
  syncdir(local)
 return stats
def compatibility(meta,actual_image,data_digest,expected,actual,program):
 issues=[]
 if meta.get('image')!=actual_image:issues.append('image_changed')
 if meta.get('data')!=data_digest:issues.append('data_mount_changed')
 if meta.get('worker')!=expected or actual!=expected:issues.append('worker_changed')
 if meta.get('program')!=program:issues.append('launcher_changed')
 return issues

def classify(r):
 issues=[]
 if not r['timer'] or not r['original']:issues.append('timer_inactive')
 if r['result']!='success' or r['exit']!='0':issues.append('worker_failed')
 if r['app']!='running':issues.append('web_not_running')
 if not r['version']:issues.append('recheck_version')
 if not r['hashes']:issues.append('recheck_bundle')
 if r['freeMiB']<=1024 or r['cacheMiB']>=896:issues.append('storage')
 if r['reportAgeH']>24:issues.append('no_recent_success')
 if r['partial']:issues.append('partial_failure')
 if r['cacheBlocked']:issues.append('cache_review')
 return issues
