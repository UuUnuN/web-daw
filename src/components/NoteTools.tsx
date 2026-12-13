import { useEffect, useRef, useState } from 'react';
import type { MidiClip, Note } from '../types';
import { useDAW } from '../state/store';
import { uid } from '../utils/misc';
import { chords, transform, type Transform } from '../utils/noteTools';
import { ParamSlider } from './ui';
import { CloseIcon } from './icons';

const tools = {
  chord: ['生成和弦', '以每个音符为根音叠加和声，跳过已有的同音和超出 MIDI 范围的音。'],
  arp: ['琶音', '将同时起奏的和弦按顺序拆分，在下一组起音或和弦结束时停止。单音保持不变。'],
  legato: ['连奏', '将每组音符的结尾对齐到下一组起音，最后一组保持原长。'],
  reverse: ['节奏倒序', '沿乐句的时间中心翻转音符位置，保留音长、音高和力度。'],
  velocity: ['力度渐变', '按起音时间线性调整力度。同时起奏的音符共享力度，单组使用起始值。']
};

function Preview({ before, after }: { before: Note[]; after: Note[] }) {
  const all = before.concat(after);
  if (!all.length) return null;
  const low = all.reduce((p,n) => Math.min(p,n.pitch),127);
  const high = all.reduce((p,n) => Math.max(p,n.pitch),0);
  const start = all.reduce((v,n) => Math.min(v,n.start),Infinity);
  const end = all.reduce((v,n) => Math.max(v,n.start+n.length),0);
  const row = Math.min(13, 96 / (high-low+1));
  const scale = 500 / Math.max(end-start,.001);
  return <svg viewBox="0 0 500 112" className="nt-preview" aria-label="音符预览">
    {Array.from({length:15},(_,i) => <path key={i} d={'M'+(i+1)*31.25+' 0v112'} stroke="var(--line-soft)" />)}
    {[before,after].map((notes,i) => <g key={i} fill={i ? 'var(--accent-2)' : 'var(--text-dim)'}>
      {notes.map((n,k) => <rect key={k} x={(n.start-start)*scale} width={Math.max(1,n.length*scale-.7)}
        y={56+((high+low)/2-n.pitch-.5)*row} height={Math.max(.65,row*.86)}
        opacity={i ? .15+.85*n.velocity/127 : .35} rx={1} />)}
    </g>)}
  </svg>;
}

export function NoteTools({ clip, selected, drum }: {clip: MidiClip; selected: Set<string>; drum: boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind,setKind] = useState<Transform['kind']>(drum ? 'velocity' : 'chord');
  const [chord,setChord] = useState<keyof typeof chords>('大三和弦');
  const [direction,setDirection] = useState<'up'|'down'|'bounce'>('up');
  const [step,setStep] = useState(.25);
  const [gate,setGate] = useState(85);
  const [from,setFrom] = useState(55);
  const [to,setTo] = useState(115);
  const [open,setOpen] = useState(false);
  useEffect(() => { if (open) ref.current?.showModal(); },[open]);

  const source = clip.notes.filter(n => n.start >= clip.offset && n.start < clip.offset+clip.length);
  const picked = source.filter(n => selected.has(n.id));
  const hasSelection = clip.notes.some(n => selected.has(n.id));
  const before = hasSelection ? picked : source;
  const ids = new Set(before.map(n => n.id));
  const rest = clip.notes.filter(n => !ids.has(n.id));
  const options: Transform = kind === 'chord' ? { kind,chord }
    : kind === 'arp' ? { kind,direction,step,gate }
    : kind === 'velocity' ? { kind,from,to } : { kind };
  let after: Note[] = [];
  let error = '';
  if (open) {
    try {
      const bounded = kind === 'arp' || kind === 'reverse'
        ? before.map(n => n.start+n.length > clip.offset+clip.length
          ? {...n, length: clip.offset+clip.length-n.start} : n)
        : before;
      after = transform(bounded,options,rest);
    }
    catch (e) { error = (e as Error).message; }
  }
  const originals = new Map(before.map(n => [n.id,n]));
  const changed = after.length !== before.length || after.some(n => {
    const prev = originals.get(n.id);
    return !prev || n.start !== prev.start || n.length !== prev.length || n.velocity !== prev.velocity;
  });
  const close = () => ref.current?.close();
  function apply() {
    const notes = after.map(n => n.id ? n : {...n,id:uid('note')});
    const state = useDAW.getState();
    state.updateProject(project => {
      for (const track of project.tracks) {
        const target = track.clips.find(c => c.id === clip.id);
        if (target?.kind === 'midi') {
          target.notes = rest.concat(notes).sort((a,b) => a.start-b.start || a.pitch-b.pitch);
          break;
        }
      }
    });
    state.setUI({ selectedNoteIds: notes.map(n => n.id) });
    state.toast(tools[kind][0]+'已应用，可撤销', 'success');
    close();
  }
  return <>
    <button className="btn small primary" disabled={!before.length} onClick={()=>setOpen(true)}
      title={before.length ? '对选区或当前片段应用音符变换' : '请先在片段内添加或选择音符'}>音符工具</button>
    {open && <dialog className="dialog nt-dialog" ref={ref} onClose={()=>setOpen(false)}
      aria-label="音符工具" onKeyDown={e=>e.stopPropagation()}>
      <div className="dialog-head">
        <h2>音符工具 · {picked.length ? '选中音符' : '当前片段'} · {before.length} 个音符</h2>
        <button className="icon-btn" aria-label="关闭" onClick={close}><CloseIcon /></button>
      </div>
      <div className="dialog-body">
        <div className="nt-row">
          {(Object.keys(tools) as Transform['kind'][]).filter(k=>!drum || k==='velocity' || k==='reverse').map(k =>
            <button key={k} aria-pressed={k===kind} className={'btn small'+(kind===k?' primary':'')} onClick={()=>setKind(k)}>{tools[k][0]}</button>)}
        </div>
        <div className="nt-caption">{tools[kind][1]}</div>
        {kind==='chord' && <label className="nt-row">和弦类型
          <select className="select-mini" value={chord} onChange={e=>setChord(e.target.value as keyof typeof chords)}>
            {Object.keys(chords).map(c=><option key={c}>{c}</option>)}
          </select>根音 + {chords[chord].join(' / ')} 半音
        </label>}
        {kind==='arp' && <>
          <div className="nt-row">
            方向<select aria-label="方向" className="select-mini" value={direction} onChange={e=>setDirection(e.target.value as typeof direction)}>
              <option value="up">上行</option><option value="down">下行</option><option value="bounce">往返</option>
            </select>
            步长<select aria-label="步长" className="select-mini" value={step} onChange={e=>setStep(Number(e.target.value))}>
              {[1,.5,1/3,.25,.125].map((v,i)=><option key={v} value={v}>{['1/4','1/8','八分三连音','1/16','1/32'][i]}</option>)}
            </select>
          </div>
          <ParamSlider label="音长占比" value={gate} min={10} max={100} step={1} unit="%" onChange={setGate}/>
        </>}
        {kind==='velocity' && <>
          <ParamSlider label="起始力度" value={from} min={1} max={127} step={1} onChange={setFrom}/>
          <ParamSlider label="结束力度" value={to} min={1} max={127} step={1} onChange={setTo}/>
        </>}
        <Preview before={before} after={after}/>
        <div className="nt-caption" role="status">{error || (!changed ? (kind==='arp' ? '请选中同时起奏的和弦。' : '当前参数不会改变音符。')
          : '灰色为原音符，青色为预览 · 变换后 '+after.length+' 个音符')}</div>
      </div>
      <div className="dialog-foot">
        <button className="btn" onClick={close}>取消</button>
        <button className="btn primary" disabled={!!error || !changed} onClick={apply}>应用变换</button>
      </div>
    </dialog>}
  </>;
}
