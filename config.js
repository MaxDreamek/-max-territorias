// ================== НАСТРОЙКИ ==================
// 1) Вставьте сюда конфиг вашего проекта Firebase
//    (Firebase Console → Project settings → Your apps → Web app → firebaseConfig).
// 2) Пока apiKey пустой — сайт работает в ДЕМО-режиме (данные только в вашем браузере,
//    вход: admin / admin).
export const CONFIG = {
  firebase: {
    apiKey: "AIzaSyCAHt6aGgymJdONHLfEx_6fQr1j0jTAbIk",
    authDomain: "max-territorial.firebaseapp.com",
    projectId: "max-territorial",
    storageBucket: "max-territorial.firebasestorage.app",
    messagingSenderId: "1063098479918",
    appId: "1:1063098479918:web:a9519db6f9aeb87d81b6bf",
  },

  // Имя базы Firestore (в консоли Firebase: Firestore → Database → выпадающий список)
  databaseId: "default",

  // Логин администратора (только он может выдавать доступы).
  // В Firebase он создаётся как пользователь  admin@pits.app
  adminLogin: "admin",

  // Служебный «домен» для логинов (логин giorgi → giorgi@pits.app). Менять не нужно.
  loginDomain: "pits.app",

  // За сколько минут до окна статус становится «Скоро респ»
  soonMinutes: 30,

  // Территориалки. respMin / respMax — окно респа в часах.
  pits: [
    { id: "dengaik", name: "Денгайк", respMin: 4, respMax: 5 },
    { id: "moton",   name: "Мотон",   respMin: 4, respMax: 5 },
  ],
};
