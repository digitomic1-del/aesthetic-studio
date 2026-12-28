import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
const ffprobe = process.env.FFPROBE_BIN || 'ffprobe';
const dir = path.resolve('output');
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f)=>/\.mp4$/i.test(f)).sort() : [];
let bad = 0;
for (const f of files) {
  const r = spawnSync(ffprobe, ['-v','error','-show_entries','stream=codec_name,width,height,avg_frame_rate,nb_frames,pix_fmt','-show_entries','format=duration,bit_rate','-of','default=noprint_wrappers=1', path.join(dir,f)], {encoding:'utf8'});
  const out = (r.stdout||'').trim();
  const ok = /codec_name=h264/.test(out) && /width=1080/.test(out) && /height=1920/.test(out) && /avg_frame_rate=60\/1/.test(out) && /pix_fmt=yuv420p/.test(out);
  const dur = Number((out.match(/^duration=(.*)$/m)||[])[1]||0);
  const okDur = dur > 10 && dur < 60;
  console.log(`${ok && okDur ? 'OK':'BAD'} ${f}\n${out}\n`);
  if(!(ok && okDur)) bad++;
}
if (!files.length) { console.log('No hay mp4 en output/'); process.exit(1); }
process.exit(bad?1:0);
