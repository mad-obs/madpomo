/* ==========================================================================
   madpomo — the settings page (settings.html only)

   Each control names the setting it edits with a data- attribute, so the
   wiring is one loop per control type instead of one listener per row.
   Every change is written to localStorage immediately.
   ========================================================================== */

(function () {
  const page = document.getElementById("settings-page");
  if (!page) return;

  const resetDialog = document.getElementById("reset-dialog");

  /* --------------------------------------------------------------------------
     Draw the stored values into the controls
     -------------------------------------------------------------------------- */

  function renderSteppers() {
    page.querySelectorAll(".stepper").forEach(function (stepper) {
      const value = MP.settings[stepper.dataset.setting];
      const field = stepper.querySelector(".stepper__value");
      // not under the hands of someone typing in it
      if (field !== document.activeElement || !field.dataset.typed) field.value = value;
      stepper.querySelector('[data-direction="down"]').disabled = value <= Number(stepper.dataset.min);
      stepper.querySelector('[data-direction="up"]').disabled = value >= Number(stepper.dataset.max);
    });
  }

  function renderToggles() {
    page.querySelectorAll(".toggle__input").forEach(function (input) {
      input.checked = Boolean(MP.settings[input.dataset.setting]);
    });
  }

  function renderSegmented() {
    page.querySelectorAll(".segmented[data-setting]").forEach(function (group) {
      const value = MP.settings[group.dataset.setting];

      group.querySelectorAll(".segmented__item").forEach(function (item) {
        item.classList.toggle("segmented__item--active", item.dataset.value === value);
        item.setAttribute("aria-pressed", item.dataset.value === value ? "true" : "false");
      });
    });
  }

  function renderAll() {
    renderSteppers();
    renderToggles();
    renderSegmented();
  }

  /* --------------------------------------------------------------------------
     Changes
     -------------------------------------------------------------------------- */

  function applyChange() {
    MP.saveSettings();
    if (MP.timer) MP.timer.settingsChanged();
    MP.dataChanged();
    renderAll();
  }

  function setNumber(stepper, value) {
    const min = Number(stepper.dataset.min);
    const max = Number(stepper.dataset.max);
    MP.settings[stepper.dataset.setting] = Math.min(max, Math.max(min, value));
    applyChange();
  }

  /* The number between - and + can be typed, because from 25 to 50 is a lot of
     clicks. It counts once it is done, so the clock does not follow every
     digit on the way there. */
  page.querySelectorAll(".stepper__value").forEach(function (field) {
    const stepper = field.closest(".stepper");

    function commit() {
      if (!field.dataset.typed) return;
      delete field.dataset.typed;
      const typed = parseInt(field.value, 10);
      if (Number.isFinite(typed)) setNumber(stepper, typed);
      renderSteppers();
    }

    // the whole number is selected, so typing replaces it
    field.addEventListener("focus", function () { field.select(); });
    field.addEventListener("blur", commit);
    field.addEventListener("input", function () {
      field.dataset.typed = "yes";
      field.value = field.value.replace(/\D/g, "").slice(0, 3);
    });

    field.addEventListener("keydown", function (event) {
      if (event.key === "Enter") commit();
      if (event.key === "Escape") {
        delete field.dataset.typed;
        renderSteppers();
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        delete field.dataset.typed;
        setNumber(stepper, MP.settings[stepper.dataset.setting] + (event.key === "ArrowUp" ? 1 : -1));
      }
      if (["Enter", "Escape", "ArrowUp", "ArrowDown"].indexOf(event.key) !== -1) field.select();
    });
  });

  page.addEventListener("click", function (event) {
    const stepperBtn = event.target.closest(".stepper__btn");

    if (stepperBtn) {
      const stepper = stepperBtn.closest(".stepper");
      const step = Number(stepper.dataset.step || 1);
      const direction = stepperBtn.dataset.direction === "down" ? -1 : 1;
      setNumber(stepper, MP.settings[stepper.dataset.setting] + direction * step);
      return;
    }

    const segmentedItem = event.target.closest(".segmented[data-setting] .segmented__item");

    if (segmentedItem) {
      const group = segmentedItem.closest(".segmented");
      MP.settings[group.dataset.setting] = segmentedItem.dataset.value;
      applyChange();
    }
  });

  page.addEventListener("change", function (event) {
    const input = event.target;
    if (!input.classList.contains("toggle__input")) return;

    const key = input.dataset.setting;
    MP.settings[key] = input.checked;

    /* Desktop notifications need the browser's permission, and a browser
       only grants it from a real click, which this is. */
    if (key === "desktopNotifications" && input.checked && MP.canNotify()) {
      if (Notification.permission === "denied") {
        MP.settings[key] = false;
        input.checked = false;
        window.alert(MP.translate(MP.NOTIFICATIONS_BLOCKED));
      } else {
        MP.askToNotify().then(function (answer) {
          if (answer === "granted") return;
          MP.settings[key] = false;
          MP.saveSettings();
          renderToggles();
        });
      }
    }

    applyChange();
  });

  /* --------------------------------------------------------------------------
     Export
     -------------------------------------------------------------------------- */

  const exportBtn = document.getElementById("export-btn");

  if (exportBtn) {
    exportBtn.addEventListener("click", MP.exportData);
  }

  /* --------------------------------------------------------------------------
     Import — the other half of export

     An export nothing can read back is not a backup, so this is what makes
     the file worth keeping. It reads the file, says what is in it, and
     replaces nothing until that has been confirmed.
     -------------------------------------------------------------------------- */

  const importBtn = document.getElementById("import-btn");
  const importInput = document.getElementById("import-input");
  const importHint = document.getElementById("import-hint");
  const importDialog = document.getElementById("import-dialog");
  const importHintText = importHint ? importHint.textContent : "";

  /* Held between picking the file and confirming the replacement. */
  let pendingBackup = null;

  function setImportProblem(message) {
    if (!importHint) return;
    importHint.textContent = message;
    importHint.classList.add("setting__hint--error");
  }

  function clearImportProblem() {
    if (!importHint) return;
    importHint.textContent = importHintText;
    importHint.classList.remove("setting__hint--error");
  }

  if (importBtn && importInput && importDialog) {
    importBtn.addEventListener("click", function () {
      clearImportProblem();
      importInput.click();
    });

    importInput.addEventListener("change", function () {
      const file = importInput.files && importInput.files[0];
      if (!file) return;

      file.text().then(function (text) {
        /* Cleared either way: without this, picking the same file a second
           time is not a change and the event never fires again. */
        importInput.value = "";

        const result = MP.readBackup(text);

        if (!result.ok) {
          setImportProblem(result.error);
          return;
        }

        pendingBackup = result.data;
        document.getElementById("import-dialog-summary").textContent = result.summary;
        importDialog.showModal();
      }).catch(function (error) {
        importInput.value = "";
        setImportProblem("that file could not be read.");
        console.warn("madpomo: could not read the chosen file.", error);
      });
    });

    document.getElementById("import-dialog-keep").addEventListener("click", function () {
      pendingBackup = null;
      importDialog.close();
    });

    document.getElementById("import-dialog-confirm").addEventListener("click", function () {
      if (!pendingBackup) return;
      const imported = MP.applyBackup(pendingBackup);
      pendingBackup = null;
      importDialog.close();
      if (imported) window.location.reload();
      else setImportProblem("there is not enough storage for that backup. nothing was imported.");
    });
  }

  /* --------------------------------------------------------------------------
     Help — the tutorial lives on the board, so both buttons send you there
     -------------------------------------------------------------------------- */

  const tutorialBtn = document.getElementById("tutorial-btn");

  if (tutorialBtn) {
    tutorialBtn.addEventListener("click", function () {
      MP.keepSound();
      window.location.href = "index.html?tour=1";
    });
  }

  const welcomeResetBtn = document.getElementById("welcome-reset-btn");

  if (welcomeResetBtn) {
    welcomeResetBtn.addEventListener("click", function () {
      try {
        localStorage.removeItem(MP.KEYS.tutorial);
      } catch (error) {
        console.warn("madpomo: could not clear the tutorial flag.", error);
      }
      welcomeResetBtn.textContent = "it will ask again";
      welcomeResetBtn.disabled = true;
    });
  }

  /* --------------------------------------------------------------------------
     Legal — terms and privacy are dialogs, not pages
     -------------------------------------------------------------------------- */

  page.addEventListener("click", function (event) {
    const opener = event.target.closest("[data-dialog]");
    if (!opener) return;
    const dialog = document.getElementById(opener.dataset.dialog);
    if (dialog) dialog.showModal();
  });

  document.querySelectorAll("[data-dialog-close]").forEach(function (button) {
    button.addEventListener("click", function () {
      const dialog = button.closest("dialog");
      if (dialog) dialog.close();
    });
  });

  /* The about page links here with ?legal=terms or ?legal=privacy, so the
     texts only exist once. */
  const legal = new URLSearchParams(window.location.search).get("legal");

  if (legal === "terms" || legal === "privacy") {
    const dialog = document.getElementById(legal + "-dialog");
    if (dialog) dialog.showModal();
    window.history.replaceState({}, "", window.location.pathname);
  }

  /* --------------------------------------------------------------------------
     Danger zone
     -------------------------------------------------------------------------- */

  const resetAllBtn = document.getElementById("reset-all-btn");

  if (resetAllBtn && resetDialog) {
    resetAllBtn.addEventListener("click", function () {
      resetDialog.showModal();
    });

    document.getElementById("reset-dialog-keep").addEventListener("click", function () {
      resetDialog.close();
    });

    document.getElementById("reset-dialog-confirm").addEventListener("click", function () {
      // a running clock would save itself again before the page reloads
      MP.frozen = true;
      Object.keys(MP.KEYS).forEach(function (name) {
        try {
          localStorage.removeItem(MP.KEYS[name]);
        } catch (error) {
          console.warn("madpomo: could not clear " + MP.KEYS[name] + ".", error);
        }
      });

      resetDialog.close();
      window.location.reload();
    });
  }

  // another window may have changed a setting
  MP.onDataChanged(renderAll);
  renderAll();
})();
