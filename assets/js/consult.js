/* 咨询内容只在当前页面整理，不保存、不发送。 */
(function () {
  'use strict';
  var panel = document.getElementById('consult-fields');
  var output = document.getElementById('consult-template');
  if (!panel || !output) return;
  var status = document.getElementById('consult-status');
  var year = document.getElementById('consult-year');
  var fields = Array.from(panel.querySelectorAll('[data-consult-label]'));

  function update() {
    output.value = fields.filter(function (field) {
      return field.value.trim();
    }).map(function (field) {
      return field.dataset.consultLabel + '：' + field.value.trim();
    }).join('\n');
    status.textContent = '';
  }

  panel.addEventListener('input', update);
  panel.addEventListener('change', update);
  document.getElementById('consult-clear').addEventListener('click', function () {
    fields.forEach(function (field) { if (field !== year) field.value = ''; });
    year.selectedIndex = 0;
    output.scrollTop = 0;
    update();
    status.textContent = '已清空填写内容，申请年份已恢复为' + year.value + '。';
    year.focus();
  });
  update();
  document.getElementById('consult-output').hidden = false;
})();
