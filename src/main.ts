import './style.css';
import { startApp } from './app';

// 캔버스에서 쓰는 글꼴은 미리 불러 둔다 (DOM 에서 아직 안 쓰였으면 브라우저가 내려받지 않으므로)
if (document.fonts) {
  for (const f of ['12px Galmuri11', '12px "Galmuri11 Bold"', '24px "Black Han Sans"']) void document.fonts.load(f, '가A1').catch(() => {});
}

startApp(document.getElementById('app')!);
