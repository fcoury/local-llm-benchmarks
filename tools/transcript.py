"""Render a review copy. Never commit native session files or unreviewed output."""
import argparse, collections, datetime, html, io, json, pathlib, re, subprocess, tarfile

def clean(s):
    s = re.sub(r'/(?:private/)?var/folders/\S+|/private/tmp/[^/\s]+/', '[local attachment] ', s)
    s = re.sub(r'/Users/[^/\s]+', '~', s)
    s = re.sub(r'/home/[^/\s]+', '~', s)
    s = re.sub(r'(?i)(?:\b(?:0x)?[0-9a-f]{2}([ ,:]+)){6,}(?:0x)?[0-9a-f]{2}', '[bytes omitted]', s)
    s = re.sub(r'[a-zA-Z0-9+/]{100,}={0,2}', '[encoded data omitted]', s)
    return re.sub(r'https?://[^\s)]+', '[link]', s)

def render(paths, kind, dest):
    rows, counts = [], collections.Counter()
    def emit(t, label, body=''):
        if isinstance(t,(int,float)):
            t = datetime.datetime.fromtimestamp(t/1000,datetime.timezone.utc).isoformat()
        counts[label] += 1
        if body and (len(body)>4096 or re.search(r'<(?:analysis|summary|thinking|think|system-reminder)\b|system prompt|system-reminder|(?:hmm.{1,6}){6}',body,re.I)):
            body='[long or internal block withheld]'
        if body:
            rows.append('**'+str(t or '')+' · '+label+'**\n\n<pre>'+html.escape(clean(body))+'</pre>\n')
        else:
            rows.append('- '+str(t or '')+' · '+label)
    def tool(name):
        return name if re.fullmatch(r'[\w.-]{1,42}',name or '') else 'tool'
    for path in paths:
        data = subprocess.check_output(['zstd','-dc',str(path)])
        if kind=='Vibe':
            entries = {}
            with tarfile.open(fileobj=io.BytesIO(data)) as tar:
                for f in sorted(tar,key=lambda m:m.name):
                    if not f.name.endswith('.jsonl'): continue
                    for line in tar.extractfile(f):
                        p=json.loads(line)['payload']
                        for d in p.get('delta',[]):
                            for item in [d.get('entry')]+d.get('state',{}).get('history',{}).get('entries',[]):
                                if item: entries[item['id']]=item
            for e in sorted(entries.values(),key=lambda x:x.get('createdAt',0)):
                t=e.get('createdAt')
                if e['type']=='effect':
                    status=tool(e['state'].get('status','unknown'))
                    emit(t,'Tool '+tool(e.get('title'))+' · '+status)
                elif e['type']=='message':
                    for c in e['content']:
                        if c.get('type')=='text': emit(t,e['role'],c['text'])
                elif e['type']=='checkpoint': emit(t,'Checkpoint')
            continue
        for line in data.splitlines():
            e=json.loads(line)
            t=e.get('timestamp',e.get('time'))
            if kind=='QwenCode':
                pair = (e.get('type'), e.get('provenance'))
                if pair == ('tool_result', 'tool_result'):
                    status = e.get('toolCallResult', {}).get('status')
                    emit(t, {'success': 'Tool result', 'error': 'Tool error'}.get(status, 'Unknown status'))
                elif pair in (('user', 'real_user'), ('assistant', 'assistant_output')):
                    for part in e.get('message', {}).get('parts', []):
                        if part.get('thought') or 'thoughtSignature' in part:
                            continue
                        if part.get('text', '').strip():
                            emit(t, e['type'], part['text'])
                        if e['type'] == 'assistant' and 'functionCall' in part:
                            emit(t, 'Call ' + tool(part['functionCall'].get('name')))
                continue
            if kind=='Pi':
                if e['type']=='compaction': emit(t,'Compaction')
                m=e.get('message',{})
                if m.get('role')=='toolResult':
                    emit(t,'Tool error' if m.get('isError') else 'Tool result')
                if m.get('stopReason') in ('aborted','error','length'): emit(t,m['stopReason'])
                if m.get('role') not in ('assistant','user'): continue
            else:
                d=e.get('data',{})
                if e['type']=='job/settled': emit(t,'Job '+tool(d.get('status')))
                if e['type']=='user/message' and d.get('role')=='user':
                    if d.get('source',{}).get('kind')=='user':
                        for c in d['content']:
                            if c.get('type')=='text': emit(t,'user',c['text'])
                    continue
                if e['type']!='assistant/message': continue
                m=d['message']
            for c in m.get('content',[]):
                if c['type']=='text' and c.get('text','').strip(): emit(t,m['role'],c['text'])
                if c['type'] in ('toolCall','tool-call'):
                    name=tool(c.get('name'))
                    args=c.get('arguments',c.get('input',{}))
                    target=args.get('path','') if isinstance(args,dict) else ''
                    suffix=' '+target if re.fullmatch(r'(?:/workspace/)?(?:src/)?[\w.-]+\.(?:js|ts|html|py|css|mjs)',target or '') else ''
                    emit(t,'Call '+name+suffix)
    intro='# Public transcript\n\nRecorded dialogue and event index in UTC. Commands, raw tool output, images, hidden reasoning and internal summaries are excluded. Long blocks, byte sequences, links and local paths may be redacted. Multiple attempts can include abandoned branches. See [prompt](prompt.md) for the task.\n\n'
    (dest/'transcript.md').write_text(intro+'\n\n'.join(rows)+'\n')
    (dest/'metrics.json').write_text(json.dumps(dict(events=dict(counts),recorded_calls=sum(v for k,v in counts.items() if k.startswith(('Call ','Tool ')) and k not in ('Tool result','Tool error'))),indent=2)+'\n')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('kind',choices=['Vibe','Pi','DSH','QwenCode'])
    p.add_argument('archive',nargs='+',type=pathlib.Path)
    p.add_argument('--dest',required=True,type=pathlib.Path)
    args=p.parse_args()
    args.dest.mkdir(parents=True,exist_ok=False)
    render(args.archive,args.kind,args.dest)
