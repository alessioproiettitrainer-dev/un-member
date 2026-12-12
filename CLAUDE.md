- **Landing** `public/scopri.html` (sito a parte su www.un-member.com; i vecchi `/scopri` e `/app` reindirizzano lì), rifatta il 10/12 per convertire: hero "PIÙ FORTE. PIÙ MOBILE. PIÙ RESISTENTE." con video vero `public/media/hero.mp4` (montaggio 9:16 di 8 clip degli esercizi, tagliate con `fsX`), 14+ anni / 100K+ follower (dato di Alessio), trailer, problemi, risultati, schermate, programmi veri da `GET /api/public/programs` (filtro attrezzatura), funzionalità (solo quelle vere: niente Quality Test finché non è aperto a tutti), 3 passi, recensioni vere (`reviewsText`), prezzi calcolati dai piani (mensile/annuale + riga alimentazione), Alessio, FAQ, CTA finale, box piccolo UN-COACHING. Tutti i CTA → `/#/prova` con utm (+ `c=1/0` consenso cookie). Trailer in `public/media/trailer.mp4` (`bash tools/trailer/build.sh`). **Da fare quando ci sono i link di Play Store:** aggiornare landing.
- **Offerta a tempo** (Pannello → Impostazioni → 🏷️): `settings.promo {on, plan, price, from, to, url, label}`; `/api/settings` restituisce i piani già con l'offerta (`plansNow`, `was` barrato) solo tra le date. **Il pannello legge `GET /api/admin/settings` (originali)**, mai quelle pubbliche, e il PUT toglie `was/promo` dai piani.
- **Tracciamento** (10/12): contatori anonimi della landing `POST /api/track` (landing_view, cta_click, plans_view, coaching_click, store_click) in `db.stats[giorno][evento][utm]`; Pannello → Funnel → "Conversioni per provenienza" (`/api/admin/conversions`). Meta Pixel (`settings.metaPixelId`) solo dopo "Accetta" sulla landing (consenso in `localStorage.adc`, passato all'app con `?c=1`); nell'app `pixel()` su #/prova e all'iscrizione (CompleteRegistration/StartTrial con eventID = server). Conversions API in `capi()` (server.js) solo se `META_CAPI_TOKEN` su Render e `u.adConsent`: email sha256 + dati tecnici, mai dati del corpo/salute/foto; Purchase alla conversione con valore dal piano Kalos.
- **Player (10/12, email di Danilo):** bip più forti (`beep` 0.6, cambio esercizio EMOM più forte); se le note dicono "cambia a metà" (`HALF_RE`) doppio bip + voce "Metà. Cambia lato" a metà tempo (`halfCheck`); tasto 🎵 = musica insieme all'app (`navigator.audioSession` ambient, `P.mix`).
- **Da dove entrano** (10/12): il ping manda `app` (ios/android/pwa/web) e `os` (ios/android/desktop), salvato in `u.device`/`u.devSeen` una volta al giorno; riepilogo in Pannello → Membri ("📱 Come entrano"), dato in `/api/admin/users`.
- **App Android, tester** (10/12): test chiuso con l'elenco email "Tester UN-TIMER" (20 indirizzi, 8 attivi su 12 necessari; Alessio ha scelto di NON passare al gruppo Google `un-member-tester`, creato ma non collegato). Pagina `/android` (lasci la Gmail → `db.androidTesters`), Pannello → Membri → "📲 Tester Android" (copia email → incollale nell'elenco della Play Console → "Aggiunte: manda il link"). Avviso in Oggi per chi usa Android dal browser (`androidAsk`). Settimana in regalo automatica a chi ha finito la prova e rientra dall'app Android (header `x-app: android`, `androidWeek` in server.js, una volta, conta nelle 2 extra; `settings.androidWeek=false` la spegne).
- **Feedback belli (regola di Alessio, 11/12):** quando un membro scrive un commento o un'email positiva (email: `/api/admin/replies`; Community: `/api/admin/moderation` → `general`, foto da `/api/chatphotos/<file>`), salvalo SEMPRE su Google Drive nella cartella "UN-MEMBER · Feedback" (account uncoach.info): screenshot dell'originale in "Originali (screenshot)", card 1080x1350 pronta da pubblicare in "Pronti da pubblicare" (frase vera, solo tagliata, nome di battesimo) e una riga nel foglio "Registro feedback UN-MEMBER" (permesso di pubblicare = "da chiedere"). Mai inventare o cambiare il senso. Esclusi i clienti del coaching Kalos.
- **Challenge "21 giorni di movimento"** (12/12, lead magnet gratis): pagina `public/21giorni.html` → www.un-member.com/21giorni (in `landing/build.sh`), modulo → `POST /api/leads` (db.leads, una per email) → email con link firmati `/dl/:id/:sig?to=pdf|video` (PDF `public/media/21-giorni-di-movimento.pdf`, video YouTube). Il PDF arriva SOLO per email. Link tracciato del video nel PDF: `/v/21giorni` (`VIDEO_LINKS`). Pannello → Funnel: "📥 Email raccolte" + colonne lead_view/lead/lead_ok/video_click. ManyChat IG/FB (lo configura Alessio) → `/21giorni?utm_source=instagram|facebook&utm_medium=dm`. Sorgenti di PDF/video in scratchpad, non su git.
# UN-MEMBER — contesto del progetto

## 1. Cos'è l'app
- PWA di allenamento di **Alessio** (UN-COACH, coach di kettlebell e calisthenics). Il proprietario non è un programmatore: parlagli **in italiano**, con spiegazioni semplici e passi concreti.
- Per chi si allena a casa o al parco con kettlebell, TRX o corpo libero.
- **Oggi:** la settimana dell'utente e l'allenamento del giorno.
- **Allenamenti:**
  - "Kettlebell Volume 1/2/3" (1 kettlebell, principianti);
  - "Programma del mese" (ciclo mensile, 2 kettlebell, intermedi e avanzati);
  - TRX BASE;
  - sezioni per categoria (kettlebell/trx/calisthenics) e tutorial.
- **Player:** video di ogni esercizio, timer e voce. Blocchi intervalli, EMOM, AMRAP e a tempo.
- **Community:** chat di gruppo e messaggi privati. Il coach scrive dall'account "UN-COACH".
- **Progressi:** calendario, peso, foto prima/dopo, record e "Test livelli" (Base, Bronzo, Argento, Oro, Elite).
- **Cibo:** contacalorie e macro.
- **Accesso:**
  - prova gratuita di 7 giorni all'iscrizione (una per email);
  - poi abbonamento con i piani in Impostazioni (per esempio "Solo allenamenti" o "Allenamenti + alimentazione"). Prezzi e link di pagamento si gestiscono dal pannello: non so con certezza quali siano quelli attivi oggi.
  - il pagamento avviene fuori dall'app, tramite link esterno (le ricevute arrivano da Stripe). L'accesso lo attiva l'admin a mano dal pannello, anche pre-attivando un'email.
  - pagamenti e nutrizione dei clienti "veri" restano su **Kalos**, il gestionale esterno.

## 2. Tecnologie
- **Server:** Node ≥18 + Express (`server.js`). Database: un file JSON, `data/db.json`, sul disco persistente di Render.
- **Frontend:** JavaScript vanilla, senza framework né build. È una PWA con service worker.
- **Hosting:** Render, piano starter con disco. Ogni push su `main` viene pubblicato in automatico in 2-3 minuti.
- **Dominio** `un-member.com` (Namecheap, comprato il 3/12, DNS: CNAME app/www → un-member.onrender.com, A @ → 216.24.57.1): `www.un-member.com` = landing (server.js manda `/` a scopri.html per www e dominio nudo, che Render reindirizza su www), `app.un-member.com` = app. `PUBLIC_URL`/`APP_URL` = https://app.un-member.com. Il vecchio `un-member.onrender.com` resta attivo (app degli store, link vecchi). Chiave API di Render salvata nell'ambiente della sessione (header iniettato dal proxy su api.render.com): servizio `srv-db9qaue1egvs7388269g`. **Cloudflare** (piano Free, zona `ea7597d03b644181642c51f405836427`, nameserver mckenzie/nolan.ns.cloudflare.com, SSL Full strict, browser cache TTL = rispetta le intestazioni, video /uploads in cache) gestisce i DNS: chiave API salvata nell'ambiente (api.cloudflare.com). DNS: A @ → 216.24.57.1, CNAME app → un-member.onrender.com, CNAME www → un-member-landing.onrender.com, tutti con proxy.
- **Landing = sito statico a parte** su Render (`un-member-landing`, `srv-dc8kf1vlot8c73b2ajrg`): si costruisce da `public/scopri.html` + img/media con `landing/build.sh` a ogni push su main che tocca quei file (build filter). È su www.un-member.com (dominio nudo → www). Legge piani e recensioni da `https://app.un-member.com/api/settings` (CORS aperto). Il servizio dell'app ignora `public/scopri.html`, `public/media/**`, `landing/**` e `CLAUDE.md`: **queste modifiche si possono pubblicare quando vuoi, senza aspettare che l'app sia vuota**. `/scopri` e `/app` dell'app reindirizzano a www.
- **Link in bio** `landing/link.html` → www.un-member.com/link (bio Instagram/TikTok): prova gratis (→ landing), coaching 1 a 1 (un-coach.com), UN-TIMER (un-timer.onrender.com). Si pubblica con la landing, l'app non si riavvia.
- **Email:** Gmail via nodemailer (SMTP) e imapflow + mailparser per leggere le risposte (`mailer.js`, `inbox.js`).
- **Kalos:** solo lettura (`kalos.js`).
- **Video:** mp4 caricati in `data/uploads`. Strumenti di taglio in Python/ffmpeg in `tools/video/` (faster-whisper, opencv).

## 3. Struttura
- **`server.js`:** tutte le API.
  - `/api/auth`, `/api/me/*`, `/api/community/*`, `/api/admin/*` (header `x-admin-key`);
  - email automatiche, campagne, `/disiscriviti`, messaggi automatici del coach.
- **`mails.js`:** testi delle email della prova (2° giorno, 4° giorno, ultimo giorno, "tutto ok?" dopo la fine).
- **`followups.js`:** email "Ci manchi".
- **`mailer.js`, `inbox.js`, `kalos.js`:** invio email, lettura delle risposte, lettura da Kalos.
- **`seed.js`:** crea dati iniziali solo se il db non esiste.
- **`public/`:**
  - `app.js` (app membri e router `#/…`), `player.js` (player degli allenamenti), `engine.js` (calcolo degli step);
  - `admin.html` + `admin.js` + `admin.css` (pannello `/admin`);
  - `style.css`, `sw.js`, `lavori.html` (pagina "Stiamo lavorando per voi" quando il server risponde 502), `img/` (foto del coach, logo UN-COACH, schermate della pagina della prova).
- **`tools/video/`:** pipeline dei video (vedi sezione 5).

## 4. Come si avvia e si pubblica
- **In locale:** `npm install`, poi `ADMIN_KEY=test123 PORT=3000 node server.js`. Pannello: `http://localhost:3000/admin`.
  - Prima dei test fai un backup di `data/db.json` e rimettilo alla fine: il db locale non va nel repository.
- **Test visivi:** Playwright in `/opt/node22/lib/node_modules/playwright/index.mjs`. Chromium headless non riproduce i video H.264: usa copie `.webm`.
- **Deploy:** `git push origin main`, poi Render pubblica da solo.
  - **Prima di ogni push su `main` controlla chi è nell'app** (regola di Alessio): `GET /api/admin/live` (header `x-admin-key`) → `inApp`, `inWorkout`, nomi; Alessio/coach non sono contati. Se qualcuno si sta allenando, aspetta e riprova dopo. Lo stesso riquadro è nel pannello, in Membri (verde/giallo/rosso). L'app manda un segnale ogni minuto (`/api/me/ping`, con il titolo dell'allenamento se il player è aperto), tenuto solo in memoria.
  - Le modifiche visibili ai clienti vanno mostrate ad Alessio con screenshot da telefono (390x844) **prima** del push. Nel frattempo si lavora su un ramo.
- **Variabili d'ambiente:** su Render (Environment), mai nel codice: il repository è pubblico. L'elenco è nella sezione 9.
- **Chiamate al server vero dalla sessione:** `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node -e "fetch(...)"` con header `x-admin-key`. Prendi la chiave da `.env` (`ADMIN_KEY`); se il file non c'è, chiedila ad Alessio. Non scriverla in nessun file che va su git.

## 5. Decisioni prese (non rimetterle in discussione)
- **Player come quello di KBMH (l'app di Vadim):**
  - vista normale di base; **schermo intero facoltativo** (8/12): tasto ⛶ nel player (`P.full`, ricordato), `renderFull` in player.js: video su tutto il telefono (cover), solo tempo + ripetizioni + nome in basso, tasti con un tocco (spariscono dopo 4 s), ✓ Fatto sempre visibile quando serve, recupero col prossimo esercizio scurito sotto il timer, EMOM con 2 video uno sopra l'altro; inquadratura verticale per esercizio `fsX` (0-100, calcolata in automatico l'8/12 per i 261 video, si regola nel pannello → Esercizi con la barra "Inquadratura a schermo intero");
  - timer su una riga;
  - riquadro video 4:3;
  - sezione "Dopo" con miniatura;
  - nessuna scritta sopra il video;
  - nel recupero schermo nero, niente sfocato.
- **Schermo sempre acceso nel player:** `keepAwake()` in `player.js` (Wake Lock rinnovato a ogni ritorno in primo piano, tocco e ogni 15 s; su iPhone o se manca, video muto `public/nosleep.mp4` in loop).
- **EMOM con 2-3 esercizi nello stesso minuto:** riquadro diviso in colonne, i video girano tutti insieme (anche su iPhone, in prova: se i telefoni vecchi scattano si torna a un video alla volta togliendolo in `splitOf`). Con 4+ esercizi un video alla volta, minimo 8 s ciascuno.
- **Schermi larghi (≥760px in orizzontale: PC, tablet, TV, telefono girato):** player a 3 colonne (timer e testo a sinistra, video al centro, "Prossimi" a destra, `upList()`), pagine fino a 1100px. Tasto 📺 = istruzioni per trasmettere (duplica schermo / Trasmetti di Chrome). Tastiera: spazio = Fatto, P = pausa, frecce = avanti/indietro; anche tasti multimediali Bluetooth. Il telefono in verticale resta com'era.
- **EMOM:** niente tasto "Fatto". Gli esercizi girano in loop. A 15 secondi dalla fine compare l'anteprima del prossimo esercizio.
- **Video:**
  - 4:3, 1280x960, in `video` e in `videoBox`;
  - inquadratura larga con lo sfondo, luce e colore uguali per tutti (`tools/video/color_ref.json`);
  - loop senza "doppia immagine": `reframe.py` + `seam.py`;
  - il server non ricomprime le clip: caricare con `?raw=1`, altrimenti Render va in crash di memoria.
- **Video da Drive:** ogni originale si scarica una volta sola. Subito si tiene una copia "master" (2560 px) in `/home/user/vids/master/` e si cancella il 4K. Riscaricare spesso dallo stesso Drive blocca i download per circa 24 ore.
- **Clienti Kalos ↔ app:** si collegano **solo per email identica**, mai per nome. Kalos è **solo lettura**: mai modificare, mai aprire chat o schede. La sincronizzazione legge due liste (solo GET): low ticket + dalla lista "Clienti" (`/salesclients/fetchSalesClients`) i clienti `role: user` con `lowTicketPlan` che nel low ticket non ci sono (i 56 € con alimentazione) — ok di Alessio del 13/11.
- **Clienti del coaching online personalizzato (Kalos): mai email di UN-MEMBER** (né campagne né inviti né "Ci manchi"), altrimenti si confondono. Le email/inviti Kalos vanno solo ai clienti low ticket (regola di Alessio del 26/11).
- **Email automatiche** (partono dall'app ogni mattina alle 10, dalla Gmail uncoach.info):
  - prova: 2° giorno, 4° giorno, ultimo giorno, "tutto ok?" 2-4 giorni dopo la fine;
  - "Ci manchi" a chi non apre l'app da più di 3 giorni: la prima dopo 4 giorni, poi ogni 7, **al massimo 6 in tutto**, ognuna con un testo diverso (6 testi, mai lo stesso due volte; `followupMail` in Impostazioni) — richiesta di Alessio del 29/11;
  - **email non valide:** ogni mattina prima degli invii il server legge le email tornate indietro (`inbox.fetchBounces`, solo errori definitivi 5.x.x) e le mette in `db.bounced`: a quegli indirizzi non parte più niente (`isUnsub`). Nel pannello, Email: "email non valide";
  - ogni email ha "Cancellati qui" (`/disiscriviti`, lista `db.unsubscribed`), che vale anche per le campagne.
- **Funnel della prova** (`funnel.js`, pannello → Funnel, acceso/spento con un tasto, testi modificabili): giorno 0 benvenuto in chat (coachMsg0), 1 email primo allenamento, 2 notifica solo a chi non si è allenato, 3 chat "come va", 4 email riprova sociale (recensioni vere), 5 email "domani finisce", 6 email ultimo giorno con i piani, 8 email feedback con motivi a un tocco (`/fb`), 13 email riattivazione. Varianti: mai allenato / 1-2 / 3+. Si ferma all'abbonamento. Vale per le prove iniziate da quando si accende (`db.funnelFrom`); per quelle prima restano le email vecchie. Click (`/go`) e aperture (`/o`) tracciati, eventi "ha guardato i piani" dall'app (`/api/me/event`). **Regola: un solo contatto automatico al giorno per persona** (`u.lastContact`, `contactedToday`): vale per funnel, email della prova, Ci manchi, messaggi automatici del coach e promemoria push; le campagne contano come contatto. Prove in locale: `MAIL_DRYRUN=1` (email in `data/mail-dryrun.jsonl`), giro forzato con `POST /api/admin/mail/run`.
- **Email a gruppi:** si fanno con `POST /api/admin/campaign`. La stessa etichetta non arriva due volte alla stessa persona. **Mostra sempre il testo ad Alessio prima di inviare.**
- **Risposte dei clienti:** si leggono da `GET /api/admin/replies` e si risponde con `POST /api/admin/reply`, sempre dopo l'ok di Alessio.
  - Una settimana di prova in più (`/users/:id/extra-week`) va solo a chi ha avuto problemi o non è riuscito a provare: **massimo 2 a persona**.
- **Messaggi del coach nella chat privata:** benvenuto con il video e l'invito alla community, poi 3° e 6° giorno (`coachMsg0/3/6`).
  - Le risposte dei membri fanno partire un'email di avviso a uncoach.info. Il nome dell'account resta "UN-COACH".
- **Programmi:** ogni programma ha `equipment` (kb1/kb2/trx/bar/band/bw) e `category`. Allenamenti mostra righe che scorrono di lato e mette in fondo i programmi per cui manca l'attrezzatura.
- **Primo accesso:** questionario → programma consigliato (`quizRecommend`). L'attrezzatura si cambia dal Profilo.
- **Pagina della prova** `#/prova` (pubblicità Meta e TikTok):
  - salva la provenienza utm in `u.source`; nel pannello c'è il riquadro "Da dove arrivano";
  - la testimonianza compare solo se `settings.provaTestimonial.text` è valorizzato. **Mai inventare testimonianze.**
- **Prova finita / scaduti:** solo la schermata per abbonarsi (`paywallView`, senza barra in basso), ricontrollo dell'accesso a ogni ritorno nell'app (`hasAccessNow`).
- **Programmi a fasi:** `p.stages` (es. [4,4,4]); con le fasi il campo `week` degli allenamenti è il numero della fase, che si ripete per le sue settimane (`stageOf` in server.js e app.js). Categoria `quick` = "20 Minuti Training".
- **Programmi a livelli** (Delta/Gamma/Beta/Alpha, dal più facile): esercizio con `levels` [{exerciseId, reps}×4] e `fam` (famiglia, es. "H"); `exerciseId` = livello 1 (salvato da `syncLevels`). Il membro sceglie il livello di tutto il programma (pagina del programma) o per famiglia (sotto ogni esercizio); salvato in `u.levels[pid] = {all, fam}` (`PUT /api/me` con `levels`), applicato da `withLevels` (engine.js) in `getProgram`. Pannello: casella "Programma a livelli" + "+ 4 livelli" sotto ogni esercizio. Bozze del 7/12: UN SINGLE KB, UN SINGLE CLUBBELL, UN HYBRID CLUBBELL + KETTLEBELL e UN BODYWEIGHT (18 sedute ciascuno, attrezzatura `club` = Clava), esercizi nuovi senza video.
- **Categorie UN METHOD e plugin** (7/12): `unmethod` (protocolli 6 settimane a 4 livelli, con i pesi consigliati per kettlebell/clava in descrizione), `strength` (Plugin Strength), `finisher` (Plugin Finisher); in `CAT_LABEL`/`CAT_SUB` (app.js) e `PCATS` (admin.js). UN STRENGTH 01 (pubblicato): 6 settimane, dispari A1+B1, pari A2+B2, solo il lavoro (niente riscaldamento nelle schede: in descrizione "prima del protocollo dopo il suo riscaldamento, o in giorni separati riscaldandosi da soli"). Il programma mensile che cambia resta a parte (da gennaio). UN STRENGTH 01 Double Kettlebell: bozza finché Alessio non gira il Bulgarian Split Squat 2KT.
- **Regola (7/12): un programma si pubblica solo se tutti i suoi esercizi hanno il video.** Se ne manca uno resta in bozza; niente sostituzioni senza chiedere.
- **Livelli:** sempre Delta/Gamma/Beta/Alpha. Il membro sceglie il livello quando segue il programma o prima della prima seduta (`levelSheet` in app.js); nella pagina dell'allenamento si cambia per tutta la seduta.
- **Descrizioni:** ogni esercizio ha `cues` (come si esegue, 1-2 frasi) e `muscles` (muscoli coinvolti), in stile KBMH: brevi. Il vecchio testo è in `cuesOld`. Ogni programma ha in fondo alla descrizione "Cosa allena: … / Cosa non c'è: …". **Quando Alessio aggiunge esercizi o programmi nuovi, scrivi anche questi testi** (guarda gli esercizi usati nei workout).
- **Quality Test** (`public/qtest.js`): la fotocamera conta le ripetizioni valide di piegamenti, trazioni strict, toes to bar strict e burpee 5' (il complex resta a mano). MediaPipe Pose gira sul telefono (libreria da `node_modules/@mediapipe/tasks-vision` servita su `/vendor/mediapipe`, modello da storage.googleapis.com), il video non esce dal telefono. Prima 1 ripetizione di riferimento, che può solo rendere più severi i minimi fissi. Alla fine la card (post 4:5 / storia 9:16) → Community, Profilo (foto `kind: 'qtest'` con `qt`, precompila "Nuovo test" dello stesso giorno), Condividi. Per ora visibile solo a coach, admin e a chi apre un link con `?qtest=1`.
- **App Android (Play Store):** TWA (Bubblewrap), pacchetto `com.uncoach.unmember`, apre `https://un-member.onrender.com/?app=android#/`. Con `?app=android` (sessionStorage) l'app nasconde prezzi e link di pagamento (regole di Google Play). `/.well-known/assetlinks.json` (in server.js `ANDROID_SHA256`: chiave di caricamento + da aggiungere quella di firma di Google Play), pagine `/privacy` e `/elimina-account`. Icona = logo "UN" bianco su scuro. Progetto Android e SDK si ricreano in `/home/user/android` (non su git); chiave di caricamento e password le ha Alessio (mai su git). Account personale: serve test chiuso con 12 tester per 14 giorni prima della produzione. **Se si rigenera il progetto con Bubblewrap:** aggiungere nel manifest `com.google.androidbrowserhelper.trusted.ManageDataLauncherActivity` (exported false, meta MANAGE_SPACE_URL = @string/launchUrl), altrimenti l'app crasha all'avvio (bug della v1); minSdk 24; repo `jcenter()` → Maven Central. Versione attuale sul Play: 2 (1.0.1).
- **App iPhone** (`ios/`, XcodeGen `project.yml` + `UNMEMBER/App.swift`): WKWebView su `?app=ios` (come Android: niente prezzi, `STORE` in app.js), bundle `theunconventionalcoach.ymove.app` (vecchia scheda App Store "UN-MEMBER" ex YMove, id 1637634457: la 2.0.0 esce come aggiornamento; team G9L6F6HZQX; iPhone + iPad; ciclo di vita UIScene con `SceneDelegate`, obbligatorio con l'SDK di iOS 27). Notifiche native Apple: la pagina parla col codice nativo (`window.webkit.messageHandlers.unmember`, risposta in `window.__unmemberPush`), il token va a `/api/me/push-ios`, il server invia via HTTP/2 con JWT (variabili Render `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_TOPIC=theunconventionalcoach.ymove.app` (chiave "UN MEMBER Push", id 9N9CPA76BF), `APNS_SANDBOX=1` solo per prove da Xcode). Si compila sul Mac di Alessio (guida per il Claude sul Mac: `AppStore/GUIDA-APP-STORE.md`, non su git). Swift non provato qui (niente Mac/Xcode).
- **Notifiche push** (web push, `web-push`, chiavi VAPID in `db.vapid`): allenamento del giorno all'orario scelto (`u.push.hour`, di base 9, solo nei giorni di allenamento; il titolo arriva dall'app con `/api/me/next`), spinta in romano se salta 3+ giorni (ogni 3 giorni, max 4 di fila), messaggi privati subito, chat di gruppo raggruppate (1 ogni 3 ore, 30 min se scrive il coach). Max 1 promemoria al giorno, solo a chi ha accesso. Testi in `PUSH_TXT` (server.js). Invito in Oggi, impostazioni in Profilo. iPhone: solo con l'app sulla schermata Home.
- **Landing** `public/scopri.html` (sito a parte su www.un-member.com; i vecchi `/scopri` e `/app` reindirizzano lì): telefono 3D con il trailer, carosello 3D delle schermate, chi è Alessio, piani presi da `/api/settings`; i bottoni portano a `/#/prova` con gli utm (di base `utm_source=landing`). Trailer 9:16 con musica originale ed effetti in `public/media/trailer.mp4`: si rifà con `bash tools/trailer/build.sh` (testi in `tools/trailer/cards.html`, musica `music.py`). **Da fare quando ci sono i link pubblici di Play Store e App Store:** nuova versione del trailer e della landing con "Disponibile ora" e i link.
- **Community:** "Gruppi" = Generale + argomenti (`settings.topics` [{id, emoji, title, desc}], si gestiscono in Pannello → Moderazione), stanze `topic-<id>` (nel db `topic:<id>`). Rispondi con citazione (`replyTo`) e cuori (`likes`, doppio tocco); notifiche: risposta subito, cuore una volta per persona, gruppi raggruppati.
- **Allenamenti:** descrizione lunga (a capo) e `introUrl` (video spiegazione YouTube, verticale 9:16) mostrati nella pagina dell'allenamento; tasto "Inizia allenamento" sia in cima sia in fondo. Anche i programmi hanno `introUrl` facoltativo ("Guarda la presentazione"), senza link il riquadro non c'è.
- **Orientamento:** l'app non è più bloccata in verticale (manifest `any`); tutorial col telefono girato a tutto schermo + tasto "Guarda in orizzontale" (fullscreen + `screen.orientation.lock`). L'app Android del Play è ancora bloccata in verticale (`orientation: 'portrait'` in `/home/user/android/twa/app/build.gradle`): serve una versione 3 se si vuole la rotazione libera.
- **Audio col tasto silenzioso (iPhone):** `navigator.audioSession.type = 'playback'` nel player (iOS 17+); nell'app iOS `AVAudioSession .playback + .mixWithOthers` (serve nuova build sul Mac).
- **Tutorial (academy/masterclass):** aree = `category` (es. "Pull Up", "Tutorial esercizi a corpo libero" = "Inizia da qui"), copertine 16:9 una per riga, ordine = `order` (l'area col numero più basso va in cima: corpo libero 1-…, Pull Up 11-15), copertina = `cover` o quella di YouTube in automatico; visti in `u.tutSeen`; ricerca. **In prova si vede solo il primo video di ogni area** (gli altri arrivano dal server con `locked`, senza `videoUrl`); con l'abbonamento tutti.
- **Ricette in Cibo** (9/12): scheda "Ricette" accanto a "Diario", 150 ricette (foto in `public/img/ricette/<id>.webp`, dati in `ricette.json` costruito con `node tools/ricette/build.mjs` da `tools/ricette/ricette-src.json` + `tools/ricette/ingredienti.txt`, grammi scritti da Claude perché il file di Alessio non li aveva: da validare). Ruoli P/C/F/V: `public/ricette.js` scala i gruppi sui macro del pasto (Colazione 25%, Pranzo 35%, Cena 30%, Spuntino 12% di `targets()`, anche quelli messi dal coach). Visibili solo ad Alessio (coach + email personale, `recipesOn` in server.js) e ai clienti del coaching se acceso `settings.recipesCoaching` (Pannello → Coaching → "🍽️ Ricette nel Cibo"). API `/api/recipes`. Pasti al giorno scelti dal membro in Ricette (`profile.mealPlan`, colazione/pranzo/cena + 0-2 spuntini, quote ricalcolate con `mealShare`); filtro Tipologia (Mediterranea = catalogo K, Vegetariana/Vegana dagli ingredienti, Animal based = AB) in `r.diet`. Il membro cambia le calorie in Cibo → Diario → "Le tue calorie e i tuoi macro" (`nutrition.kcal`, vuoto = automatico; `#/food/macro`).
- **Peso usato a fine allenamento** (10/12): riquadro facoltativo "Che peso hai usato?" solo per esercizi con attrezzi (kettlebell/swing/clava, `loadsCard` in app.js), `PUT /api/me/workouts/:id/loads` salva in `h.log` (stesso formato della scheda del coaching); "ultima volta …" la volta dopo e pesi nei Progressi.
- **Personal coaching UN-COACHING** (10/12): landing `public/coaching.html` → www.un-member.com/coaching (copiata da `landing/build.sh`, nel build filter della landing; `/coaching` dell'app reindirizza lì). Percorsi TRANSFORM 12 sett. 600 € (o 2×300) ed EVOLUTION 24 sett. 1.000 € (o 2×500), massimo 10 clienti, niente dieta. Candidatura in 3 passi → `POST /api/coaching/apply` (CORS, anti-spam, email ad Alessio) in `db.applications`. Pannello → Coaching in cima: stati nuova/call/accettata/pagata/attivo/attesa/rifiutata, "copia messaggio" col link di pagamento (`settings.coachingPay`, non pubblico) e, da pagata, col link d'invito (`coachInvites[t].appId`): chi entra ha `u.coaching.premium/path/start/end`. Posti: `/api/coaching/spots` = max − (clienti premium + `coachingOutside`), oppure `coachingFreeShow` messo a mano. Testimonianze solo vere (`coachingReviews`). Moduli da fare: 2 area cliente (dashboard, anamnesi con consensi, check settimanale), 3 Capability Assessment (radar 7 pilastri, soglie da calibrare), 4 report ogni 4 settimane, 5 vocali e prenotazione call, 6 coach collaboratori.
- **Rispondere come UN-COACH dal pannello:** Impostazioni → "Ultime risposte dei membri" → "Invia nella chat" (`POST /api/admin/coach-message {userId, text}`, con notifica). Anche da qui si può usare, sempre dopo l'ok di Alessio.
- **Coaching online** (vecchi clienti di coaching di Alessio, NON quelli di Kalos): pannello → Coaching → "Crea link d'invito" (`/#/coaching/<token>`, vale per una persona). Il cliente (`u.coaching.on`, `isClient`) usa l'app senza prova/abbonamento: Allenamenti = solo "La tua scheda" (programmi con `clientId`, invisibili agli altri, tutto sbloccato), Tutorial tutti, al posto della Community la tab "Coach" = chat privata con il coach + video degli esercizi (`/chat/:room/clip`, rimpiccioliti sul telefono a 720p, cartella privata `data/private/coachclips`, cancellati dopo 30 giorni). Check ogni 14 giorni (popup, risposte nella chat e in `u.checks`, peso anche nei Progressi). Niente email automatiche né messaggi automatici del coach. Schede: Coaching → "+ Nuova scheda" apre il costruttore.
- **Abbonamenti pagati fuori da Kalos** (es. PayPal, offerte fatte a mano da Alessio): si attivano a mano dal pannello e **non si rinnovano da soli**.
- **Traffico:** a novembre 82 GB di banda in uscita su Render (più di metà della bolletta): video e miniature chiesti dal vecchio indirizzo onrender ora fanno redirect 302 su app.un-member.com (copia Cloudflare). Il piano Starter da 7 $ basta (CPU ~0%, RAM ~25%): non serve passare a uno più grande.
- **Membri:** possono cancellare da soli l'account (Profilo → "Elimina il mio account").
- **Traduzione automatica del browser:** bloccata (notranslate).

## 6. Regole e convenzioni
- **Testi:** tutti in italiano, tono diretto e amichevole (romano leggero, "daje"). La firma è "Alessio".
- **Design:**
  - tema scuro (`--bg #0c0c0e`), arancione `--accent #ff7a00`, font **Montserrat**, titoli in maiuscolo;
  - mobile-first, niente scroll orizzontale della pagina.
- **Codice:** vanilla JS, stile compatto come quello che c'è già. Commenti brevi in italiano. Nessuna dipendenza nuova senza motivo.
- **Segreti e dati dei clienti:** mai segreti nel codice o in questo file, mai dati dei clienti nel repository. Nei mockup usa solo dati inventati.
- **Non toccare senza chiedere:** prezzi, durata della prova, email automatiche, messaggi del coach.
- **Commit:** niente identificativi del modello nei commit.
- **Risparmio:** se un lavoro ripetitivo può girare dentro l'app (server Render) invece che in una sessione di Claude, proponilo.

## 7. Bug noti e cose in sospeso
- **Pagina della prova:** ordine attuale saluto con foto → schermate → modulo (online dal 4/11). Proposta non ancora fatta: pulsante "Inizia la prova gratis ↓" sotto il saluto.
- **Proposta non ancora fatta:** quando un membro cancella l'account, toglierlo in automatico anche dalle email.
- **Video ancora da girare** (oggi ci sono quelli vecchi verticali): elastici, Bear Crawl/Cat/Ape/Kong, Quod Gecko, Quod Press Jump, Half Swop, High Bridge, Lateral/Drop/Switch Lunge, Hollow Pullover/Tuck/Negative, L-Leg/Straddle Lift, stretching, circles, Split Squat KT/2KT, Bulgarian Goblet, 360 Press, Big Halo, Goblet Twist, ATW Lunge, Deadlift 2KT Outside, Renegade Row + Push Up, EMOM Clean+Press/Squat.
  - Da rifare: Knee L-Sit, Clean 1 Arm SX, Push Press 1H SX.
  - Circa 40 tenute hanno ancora un piccolo salto nel loop.
- **In programma:** nuovi programmi TRX e calisthenics, testimonianza vera per la pagina della prova (testo e foto li manda Alessio).
- **Quality Test da provare dal telefono:** piegamenti e burpee provati su video veri (14/14 e 15/16); trazioni e toes to bar senza video di prova. Da decidere: aprirlo a tutti, eventuale livello sulla card.
- **Da verificare:** che la tastiera del telefono non copra il pulsante della pagina della prova dentro i browser di Instagram e TikTok. Non si poteva simulare: deve controllarlo Alessio dal telefono.

## 8. Istruzioni per le prossime sessioni
- Leggi questo file prima di iniziare.
- Lavora in locale. Per le modifiche visibili mostra gli screenshot e aspetta l'ok prima del push su `main`.
- A fine lavoro, se è cambiato qualcosa di importante (decisioni, file nuovi, cose in sospeso), aggiorna questo file restando sintetico.

## 9. Accessi
Le chiavi vere sono in `.env` (cartella principale del progetto, escluso da git con `.gitignore`). `.env.example` ha gli stessi nomi con i valori vuoti. Quelle di produzione sono su Render → Environment. Attenzione: la sessione cloud è temporanea e un clone nuovo non ha `.env`. Se manca, chiedi le chiavi ad Alessio.
- `ADMIN_KEY`: chiave del pannello `/admin` e delle API admin (header `x-admin-key`).
- `GMAIL_USER`: Gmail da cui partono e a cui arrivano le email dell'app (uncoach.info). È anche l'account del coach se `settings.coachEmail` non è impostato.
- `GMAIL_APP_PASSWORD`: "password per le app" di Google, per spedire (SMTP) e leggere le risposte (IMAP).
- `MAIL_FROM_NAME`: nome del mittente (vuoto = "Alessio · UN-MEMBER").
- `MAIL_DAILY_CAP`: massimo di email al giorno (vuoto = 450).
- `KALOS_EMAIL`, `KALOS_PASSWORD`: login a Kalos per leggere ogni giorno la lista low ticket (solo lettura).
- `PUBLIC_URL`, `APP_URL`: indirizzo pubblico dell'app, usato nei link delle email.
- `UNSUB_SECRET`: firma dei link "Cancellati qui" (vuoto = si usa `ADMIN_KEY`).
- `PORT`: porta del server (Render la imposta da solo; in locale 3000).
- Pagamenti: nessuna chiave. I piani sono link esterni messi in Impostazioni, non c'è un collegamento API a Stripe.
- Database: nessuna credenziale. È il file `data/db.json` sul disco di Render.
