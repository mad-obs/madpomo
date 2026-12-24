/* ==========================================================================
   madpomo (React): text that differs in the Windows app

   The web version talks about the browser, the home screen and swiping, and
   none of that is there in an installed app. Kept out of i18n-data.js, which
   the web builds ship whole, and behind a check the bundler resolves, so the
   web build does not carry it.
   ========================================================================== */

const WINDOWS_APP = import.meta.env.MODE === "windows";

export const WINDOWS_TEXT = !WINDOWS_APP ? {} : {
  columnsTitle: "getting between columns",
  columnsBody: "The board is wider than this window. These chips name every column and count what is in it. Click one to jump straight there.",
  dataBody: "There is no account and no server. Everything you type stays on this computer. Export in settings writes a copy you can keep, and import reads it back. Go start a pomodoro.",
  blocked: "notifications are blocked for madpomo. allow them in Windows settings.",
  viewFailed: "this page could not load.",
  requests: "madpomo requests nothing from the internet. The links on the about page open in your browser.",
  deleting: "Reset everything under //danger zone wipes all of it at once. The uninstaller keeps your data unless you tick the box to delete it."
};

export const WINDOWS_PT = !WINDOWS_APP ? {} : {
  [WINDOWS_TEXT.columnsTitle]: "indo de uma coluna a outra",
  [WINDOWS_TEXT.columnsBody]: "O quadro é mais largo que esta janela. Estes botões dão o nome de cada coluna e contam o que tem nela. Clique em um para ir direto até lá.",
  [WINDOWS_TEXT.dataBody]: "Não tem conta e não tem servidor. Tudo que você digita fica neste computador. O exportar, em configurações, grava uma cópia que você pode guardar, e o importar lê ela de volta. Vá começar um pomodoro.",
  [WINDOWS_TEXT.blocked]: "as notificações estão bloqueadas para o madpomo. permita nas configurações do Windows.",
  [WINDOWS_TEXT.viewFailed]: "esta página não carregou.",
  [WINDOWS_TEXT.requests]: "O madpomo não baixa nada da internet. Os links da página sobre abrem no seu navegador.",
  [WINDOWS_TEXT.deleting]: "Apagar tudo, na //zona de perigo, limpa tudo de uma vez. O desinstalador mantém seus dados, a não ser que você marque a opção de apagar."
};
