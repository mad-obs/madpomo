/* True only in the build that goes inside the Windows app
   (`npm run build:windows-ui`). A constant, so the web build drops everything
   behind it. */
export const WINDOWS_APP = import.meta.env.MODE === "windows";
