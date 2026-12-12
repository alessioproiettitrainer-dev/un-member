#!/bin/bash
# landing come sito statico a parte (Render Static Site → www.un-member.com): copia i file da public/
set -e
rm -rf landing-dist && mkdir -p landing-dist/img landing-dist/media
cp public/scopri.html landing-dist/index.html
cp public/img/coach.webp public/img/prova-*.webp landing-dist/img/
cp public/media/trailer.mp4 public/media/trailer.jpg public/media/hero.mp4 public/media/hero.jpg landing-dist/media/
cp public/icon-192.png landing-dist/
# pagina "link in bio" → www.un-member.com/link
mkdir -p landing-dist/link && cp landing/link.html landing-dist/link/index.html
# personal coaching → www.un-member.com/coaching (la candidatura va su app.un-member.com)
mkdir -p landing-dist/coaching && cp public/coaching.html landing-dist/coaching/index.html
# challenge gratuita → www.un-member.com/21giorni (l'email va su app.un-member.com/api/leads)
mkdir -p landing-dist/21giorni && cp public/21giorni.html landing-dist/21giorni/index.html
cp public/media/21-giorni-di-movimento.pdf public/media/21giorni-mockup.webp public/media/21giorni-tracker.webp landing-dist/media/
