# Bloodborne · Территориалки

Закрытый сайт с таймерами респа для Денгайка и Мотона. Работает на GitHub Pages, а логины и записи хранит в Firebase (бесплатный тариф Spark).

Пока в `config.js` пустой `apiKey`, сайт работает в **демо-режиме**: данные хранятся только в вашем браузере, вход `admin` / `admin`.

---

## 1. Firebase (~10 минут)

1. Откройте https://console.firebase.google.com → **Add project** (Google Analytics можно отключить).
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable.**
3. **Authentication → Users → Add user**:
   - Email: `admin@pits.app`
   - Password: ваш пароль администратора
   (Вход на сайте: логин `admin` + этот пароль.)
4. **Build → Firestore Database → Create database** (production mode, регион `eur3` или любой).
5. **Firestore → Rules**: вставьте содержимое файла `firestore.rules` → **Publish**.
6. **Project settings (шестерёнка) → General → Your apps → значок `</>` (Web)**. Зарегистрируйте приложение и скопируйте объект `firebaseConfig` в `config.js` (поле `firebase`).
7. **Authentication → Settings → Authorized domains → Add domain**: `ВАШ_НИК.github.io`.

## 2. GitHub Pages

1. Создайте репозиторий (например, `pits`) на https://github.com/new.
2. Загрузите туда все файлы (**Add file → Upload files**).
3. **Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save.**
4. Через 1–2 минуты сайт будет доступен по адресу `https://ВАШ_НИК.github.io/pits/`.

## 3. Выдача доступов

Войдите как `admin` → кнопка **«Доступы»** → введите логин и пароль (или нажмите «Сгенерировать») → **«Выдать доступ»**.
Ссылка на сайт, логин и пароль сразу копируются в буфер обмена, их можно переслать игроку.

- **Закрыть доступ**: игрок мгновенно теряет доступ к данным и больше не сможет войти.
- **Вернуть доступ**: включает этот логин обратно.
- **Сменить игроку пароль**: Firebase Console → Authentication → Users → удалить пользователя `логин@pits.app`, затем выдать доступ заново с тем же логином.

Зарегистрироваться самому нельзя: даже если кто-то создаст аккаунт в обход сайта, правила Firestore не покажут ему данные, пока админ не выдаст доступ.

## Настройки (`config.js`)

- `pits`: список территориалок и окна респа (`respMin` / `respMax` в часах). Сюда можно добавить новые.
- `soonMinutes`: за сколько минут до окна включается статус «Скоро респ».

Расчёт: окно = килл + `respMin` … килл + `respMax`. «Следующий +1» = килл + 2×`respMax`, «+2» = килл + 3×`respMax` (как на старом сайте). Всё время показывается по МСК, независимо от часового пояса игрока.
