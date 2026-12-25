#!/bin/bash
# landing come sito statico a parte (Render Static Site → www.un-member.com): copia i file da public/
set -e
rm -rf landing-dist && mkdir -p landing-dist/img landing-dist/media
# home del sito (chi sono + i 3 servizi) e landing dell'app su /app
cp public/sito.html landing-dist/index.html
mkdir -p landing-dist/app && cp public/scopri.html landing-dist/app/index.html
cp public/img/coach.webp public/img/uncoach.webp public/img/prova-*.webp landing-dist/img/
cp public/media/trailer.mp4 public/media/trailer.jpg public/media/hero.mp4 public/media/hero.jpg landing-dist/media/
cp public/icon-192.png landing-dist/
# pagina "link in bio" → www.un-member.com/link
mkdir -p landing-dist/link && cp landing/link.html landing-dist/link/index.html
# personal coaching → www.un-member.com/coaching (la candidatura va su app.un-member.com)
mkdir -p landing-dist/coaching && cp public/coaching.html landing-dist/coaching/index.html
# challenge gratuita → www.un-member.com/21giorni (l'email va su app.un-member.com/api/leads)
mkdir -p landing-dist/21giorni && cp public/21giorni.html landing-dist/21giorni/index.html
cp public/media/21-giorni-di-movimento.pdf public/media/21giorni-mockup.webp public/media/21giorni-tracker.webp landing-dist/media/
# pannello admin → www.un-member.com/admin: file del pannello qui, API/video/link sull'app (<base>), così le modifiche
# solo grafiche al pannello si pubblicano senza riavviare l'app
mkdir -p landing-dist/admin && cp public/admin.js public/admin.css public/style.css public/engine.js landing-dist/admin/
sed -e 's#<head>#<head>\n  <base href="https://app.un-member.com/">#' -e 's#href="/style.css"#href="https://www.un-member.com/admin/style.css"#' \
  -e 's#href="/admin.css"#href="https://www.un-member.com/admin/admin.css"#' -e 's#src="/admin.js"#src="https://www.un-member.com/admin/admin.js"#' \
  public/admin.html > landing-dist/admin/index.html
