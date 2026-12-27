# DeviceGuard

Company ke Samsung tablets ko track aur manage karne ka system. Made by Arjun Ahirwar

| Folder | Kya hai |
|---|---|
| `supabase/` | Database, roles, security rules, tablet API |
| `android/` | Tablet app + Device Owner (ek hi APK) |
| `web/` | React admin panel |

**Signing keys Git mein kabhi mat daalna.** `android/keys/` ignore hota hai.

## 1. Supabase (15 min)

1. Naya project banao. Dusre projects ke database mein ye SQL mat chalana.
2. SQL Editor mein `supabase/migrations/` ki saari files **number ke order mein** chalao.
   Teesri file `pg_cron` use karti hai. Error aaye to Database > Extensions mein `pg_cron` on karke dobara chalao.
   `supabase/tests/` wali files Supabase par mat chalana.
3. Authentication > Users mein apna user banao, phir SQL Editor mein chalao:
   `update public.profiles set role='super_admin' where email='TUMHARA_EMAIL';`
   Har naya user "pending" hota hai. Baaki logon ko role panel ke Settings se do.
4. Authentication settings mein public sign-up band kar do.
5. Project URL aur **publishable (anon) key** copy karo. Secret/service_role key kahin mat daalna.

## 2. Admin panel

```
cd web
npm install
npm run dev
```

Server ka URL aur publishable key `web/.env` mein hai. Demo data dekhna ho to `.env.local` mein dono values khali rakho.

Online panel: https://arju9gb123456.github.io/DeviceGuard-MDM/ (`web/` mein har push par apne aap update hota hai).

Vercel par dalna ho to: Root Directory `web` rakho.
Google Maps key optional hai. Daalo to Google Cloud mein use apni website tak restrict karo aur billing alert lagao. Bina key ke OpenStreetMap chalta hai.

Login ke baad **Settings > Recovery PIN sabse pehle set karo.**

**Handover page:** https://device-guard-mdm.vercel.app/handover (employee apne phone par kholta hai, tablet par nahi).

1. Panel > Employees > **Add employee**: naam, ID, PIN, phone, aur wahi **Tablets this person can use** mein tablet tick karo. Ek tablet kitne bhi logon ko de sakte ho (rotation ke liye 4 ya zyada). **Add many** mein Excel ki rows paste karo; kai tablets `;` se alag karo.
2. Tablet ke page par **People on this tablet** se poori team ek saath badal sakte ho. Tablets ki list mein **Under 4 people** filter kam staff wale tablets dikhata hai.
3. Shift badalne par tablet dene wala login karke form bharta hai. Use sirf apne tablets dikhte hain, aur lene wala usi tablet ki team mein se chunta hai. Har field aur teen photo zaroori hain. Photo sirf live khinchti hai (gallery se nahi), aur us par lat/long, time, naam aur tablet number chhapta hai; Location band ho to photo nahi khinchegi. Area se bahar li gayi photo par panel mein "Outside area" dikhta hai. Entry ke baad **Who has it now** apne aap badal jata hai.
4. Panel > Handovers: **Entries** (photos, Excel), **Today** (kis tablet ka nahi bhara), **Monthly record** (har employee ka mahina). Har tablet ki roz ek entry; working days par tay time ke baad alert. Time aur on/off Settings mein.

Photos private hain (Storage bucket `handovers`), sirf panel ke login se khulti hain.

**Client demo:** `https://<panel>/?demo`. 10 sample tablets, bina login. Asli tablets ya server se koi connection nahi, isliye client kuch bhi daba sakta hai.

## 3. APK banana

**GitHub se:** repo > Settings > Secrets and variables > Actions mein `DEBUG_KEYSTORE_B64` daalo (Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\debug.jks"))`, Linux: `base64 -w0 debug.jks`; `debug.jks` DeviceGuard.zip ke `android/keys/` mein hai). Bina key ke bana APK sirf compile check ke liye hai, use Device Owner mat banana: agla build use update nahi kar payega. Actions > Build APK > Run workflow. APK "DeviceGuard-apk" naam se milega.

**Android Studio se:** `android/` folder kholo, `debug.jks` ko `android/keys/` mein rakho, Build > Build APK.

## 4. Tablet setup, bina factory reset

Pehle sirf **1 test tablet** par karo.

1. Data ka backup lo aur accounts sync hone do.
2. Settings > Accounts se saare accounts hatao (Google, Samsung, WhatsApp, Microsoft...).
3. Secure Folder ka data bahar nikaal ke use hatao. Work Profile aur extra users bhi hatao.
4. Developer options > USB debugging on karo aur laptop se jodo.
5. Laptop par: `powershell -ExecutionPolicy Bypass -File tools\setup-tablet.ps1`. Script USB par lage sab tablets check karti hai, setup build install karti hai, Device Owner set karti hai aur permissions deti hai. Kuch raste mein ho to batati hai kya hatana hai.

   Haath se karna ho to **setup build** se (`https://<panel>/app/setup.apk`):

```
adb install -r -t setup.apk
adb shell dpm set-device-owner com.deviceguard.app/.AdminReceiver
```

6. `Success` aaye to accounts wapas add karo. Phir panel se **Update app** dabao, taaki tablet normal build par aa jaye.
7. Panel > Tablets > Add tablet se code lo, app mein daalo, aur "Finish setup" ke buttons poore karo.

| Error | Matlab |
|---|---|
| `already some accounts on the device` | `adb shell dumpsys account` chalao. `Accounts: 0` ho to tablet boot ke baad 1-2 min ruk kar command dobara chalao. Warna jo account dikhe use hatao |
| `already several users on the device` | Secure Folder / Work Profile / extra user bacha hai: `adb shell pm list users` |
| `Can't set package ... as device owner` | Android wajah nahi batata. `setup.apk` install karo, tablet restart karo, 2 min baad command dobara chalao |
| `INSTALL_FAILED_TEST_ONLY` | `-t` lagana reh gaya |

Samsung phir bhi mana kare to app bina Device Owner ke chalegi: location, battery, map, message aur ring chalenge. App block, lock aur restart nahi.

## 5. Pehla test (isi order mein)

1. App kholo > **Admin recovery** > Recovery PIN > **Clear rules**. Ye chalna chahiye.
2. **Remove Device Owner** dabao, phir step 4 ki `set-device-owner` command dobara chalao.
3. Dono theek chalein tab YouTube block, phir screen lock, phir restart test karo.
4. Wi-Fi lock aur factory reset block **sabse aakhir mein**.

## 6. Tablet atak jaye to

1. Panel > tablet > **Clear all rules** (internet chahiye)
2. App > Admin recovery > Recovery PIN (bina internet)
3. Laptop wala rescue ab nahi hai (app khud update ho sake iske liye), isliye **Recovery PIN sambhal kar rakhna**.

Wi-Fi lock 24 ghante server na milne par apne aap khul jata hai (Settings mein badal sakte ho).

Tablet kisi aur ko dena ho: pehle **Remove device control**, "Applied" dikhne ke baad **Remove from management**.

## 7. App update

Panel > tablet > **Update app**. Tablet panel ke saath publish hua naya version khud download aur install karta hai, cable ya tap ke bina. Device control on hona chahiye. Kai tablets ek saath: Tablets page par select karke "Update app".

`android/` mein `main` par har push ke baad naya version apne aap publish hota hai, par tablet par tabhi jata hai jab admin button dabaye.

Production ke liye apni release key banao (`RELEASE_KEYSTORE`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS`, `RELEASE_KEY_PASSWORD`) aur uska backup rakho. Test APK se release APK par jane ke liye Device Owner hatakar app dobara install karni padti hai, isliye 5+ tablets se **pehle** release key par aa jao.

## Automatic test

`android/` mein har push par GitHub ek Android 16 emulator par Device Owner, app block, Wi-Fi failsafe, allowlist, recovery PIN aur Device Owner hatana test karta hai (Actions > Device Owner test).

## Limits

- Tablet awake ho to command ~1 min mein pahunchti hai, sleep mein der lagti hai. Push (FCM) abhi nahi hai.
- Location Android ke hisaab se late ho sakti hai. Band ya offline tablet ki sirf last location dikhti hai.
- Area se bahar jane ka alert internet par depend karta hai. Wi-Fi wala tablet bahar offline ho jata hai, tab "Offline" alert hi signal hai.
- Live tracking battery zyada leti hai. Lost mode work hours ke bahar bhi location leta hai; ye enrollment notice mein likha hai.
- Phone alerts ntfy.sh se jate hain: sirf tablet ka naam aur problem, coordinates nahi.
- Email alerts, admin MFA aur panel se app install karwana abhi nahi hai.
- Naye tablets ka QR enrollment code app mein hai, par QR banane ka tool nahi hai aur ye test nahi hua.
- Employees ko likhit mein batao ki tablet manage hota hai aur location kab li jati hai.
