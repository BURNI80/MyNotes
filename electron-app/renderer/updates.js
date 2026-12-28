(function () {
  function androidUpdateApi(bridge) {
    if (!bridge?.checkAppUpdate) return null;
    function call(method) {
      return new Promise((resolve, reject) => {
        window.misNotasAndroidUpdateResult = (json) => {
          delete window.misNotasAndroidUpdateResult;
          const result = JSON.parse(json);
          if (result.ok) resolve(result.version);
          else reject(new Error(result.error));
        };
        bridge[method]();
      });
    }
    return {
      check: () => call('checkAppUpdate'),
      download: () => call('downloadAppUpdate'),
      install: () => call('installAppUpdate')
    };
  }

  window.initAppUpdates = async function (saveBeforeInstall) {
    const api = window.notesUpdate || androidUpdateApi(window.MisNotasAndroid);
    if (!api) return;
    const popup = document.querySelector('#update-popup');
    const status = document.querySelector('#update-status');
    const install = document.querySelector('#update-install');
    const later = document.querySelector('#update-later');
    let version;
    try { version = await api.check(); } catch { return; }
    if (!version) return;

    status.textContent = `Versión ${version}`;
    popup.hidden = false;
    later.addEventListener('click', () => { popup.hidden = true; });
    install.addEventListener('click', async () => {
      install.disabled = true;
      later.disabled = true;
      status.textContent = 'Descargando actualización…';
      try {
        await api.download();
        status.textContent = 'Guardando las notas…';
        await saveBeforeInstall(api.install);
        status.textContent = 'Sigue las indicaciones del instalador.';
      } catch (error) {
        status.textContent = error.message || 'No se pudo actualizar Mis Notas. Vuelve a intentarlo.';
      } finally {
        install.disabled = false;
        later.disabled = false;
      }
    });
  };
})();
