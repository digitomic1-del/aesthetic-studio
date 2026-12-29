import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

const ROOT = process.cwd();
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ''), true];
}));
const baseUrl = String(args.baseUrl || process.env.VIDEO_BASE_URL || 'http://localhost:8083');
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/catalog.json'), 'utf8'));

let ids = [];
if (args.all) ids = catalog.items.map((x) => x.id);
else if (args.id) ids = String(args.id).split(',').map((s) => s.trim()).filter(Boolean);
else {
  const from = Number(args.from || 1); const to = Number(args.to || from);
  ids = catalog.items.filter((x) => x.n >= from && x.n <= to).map((x) => x.id);
}
if (!ids.length) throw new Error('Sin IDs. Usar --id=video_001 o --from=1 --to=3 o --all');

const ffmpeg = process.env.FFMPEG_BIN || 'ffmpeg';
const ffprobe = process.env.FFPROBE_BIN || 'ffprobe';
const fontCandidates = [
  'C:/Windows/Fonts/arial.ttf',
  'C:/Windows/Fonts/segoeui.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
];
const fontPath = fontCandidates.find((p) => fs.existsSync(p));
if (!fontPath) throw new Error('No se encontró fuente TTF para drawtext');
const font = fontPath.replace(/\\/g, '/').replace(':', '\\:');

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/%/g, '\\%').replace(/\n/g, ' ').replace(/\r/g, ' ');

function run(cmd, cmdArgs, label) {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${label} falló (exit ${r.status})`);
}

function probe(file) {
  const r = spawnSync(ffprobe, ['-v','error','-show_entries','stream=codec_name,width,height,nb_frames,avg_frame_rate,pix_fmt','-show_entries','format=duration,bit_rate','-of','default=noprint_wrappers=1', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe falló para ${file}`);
  const out = r.stdout || '';
  const get = (k) => (out.match(new RegExp(`^${k}=(.*)$`, 'm')) || [,''])[1].trim();
  return {
    codec: get('codec_name'), width: Number(get('width')), height: Number(get('height')),
    frames: Number(get('nb_frames')), fps: get('avg_frame_rate'), pixFmt: get('pix_fmt'),
    duration: Number(get('duration')), bitRate: Number(get('bit_rate')),
  };
}

fs.mkdirSync(path.join(ROOT, 'output'), { recursive: true });
const summary = [];

for (const id of ids) {
  const item = catalog.items.find((x) => x.id === id);
  if (!item) { console.warn('skip (no existe)', id); continue; }
  console.log(`\n=== ${id} :: ${item.title} ===`);
  run(process.execPath, ['src/capture-real.mjs', `--id=${id}`, `--baseUrl=${baseUrl}`], `capture ${id}`);

  const tmp = path.join(ROOT, 'tmp', id);
  const capture = path.join(tmp, 'capture.webm');
  if (!fs.existsSync(capture)) throw new Error(`No existe captura: ${capture}`);
  const out = path.join(ROOT, 'output', `${id}.mp4`);

  const hook = esc(item.hook);
  const c1 = esc((item.captions && item.captions[0]) || item.title);
  const c2 = esc((item.captions && item.captions[1]) || item.goal);
  const cta = esc(item.cta || 'Probá Aesthetic Studio y ordená tu negocio hoy');

  const vf = [
    `scale=1080:1920:force_original_aspect_ratio=decrease`,
    `pad=1080:1920:(ow-iw)/2:(oh-ih)/2:#181416`,
    `fps=60`,
    `drawbox=x=0:y=0:w=1080:h=240:color=black@0.42:t=fill`,
    `drawbox=x=0:y=1560:w=1080:h=360:color=black@0.48:t=fill`,
    `drawtext=fontfile='${font}':text='${hook}':fontcolor=white:fontsize=56:box=1:boxcolor=black@0.35:boxborderw=24:x=(w-text_w)/2:y=84`,
    `drawtext=fontfile='${font}':text='${c1}':fontcolor=#F7E7D9:fontsize=42:box=1:boxcolor=black@0.25:boxborderw=18:x=(w-text_w)/2:y=h-300:enable='between(t,0,6)'`,
    `drawtext=fontfile='${font}':text='${c2}':fontcolor=#F7E7D9:fontsize=38:box=1:boxcolor=black@0.25:boxborderw=18:x=(w-text_w)/2:y=h-300:enable='gte(t,6)'`,
    `drawtext=fontfile='${font}':text='${cta}':fontcolor=#F5C7D8:fontsize=34:box=1:boxcolor=black@0.30:boxborderw=16:x=(w-text_w)/2:y=h-180`,
    `format=yuv420p`,
  ].join(',');

  run(ffmpeg, [
    '-y', '-i', capture,
    '-vf', vf, '-t', '18',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '60', out,
  ], `ffmpeg ${id}`);

  const meta = probe(out);
  const ok = meta.codec === 'h264' && meta.width === 1080 && meta.height === 1920 && meta.duration >= 10 && meta.fps.startsWith('60') && meta.pixFmt === 'yuv420p';
  if (!ok) throw new Error(`QC falló para ${id}: ${JSON.stringify(meta)}`);
  summary.push({ id, ...meta, ok, file: path.relative(ROOT, out) });
  console.log(`QC OK ${id}`, meta);
}

fs.writeFileSync(path.join(ROOT, 'output', 'render-summary.json'), JSON.stringify({ when: new Date().toISOString(), baseUrl, items: summary }, null, 2));
console.log(`\nListo. ${summary.length} video(s) en video-studio/output/`);
