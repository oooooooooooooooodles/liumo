# Shared select

Load `components/select.css` and `components/select.js` on the page. Mark a native
select with `data-ui-select`; the module creates its trigger, arrow, and menu.

```html
<label for="example">Language</label>
<select id="example" data-ui-select>
  <option value="zh-CN">简体中文</option>
  <option value="en">English</option>
</select>
```

The native element retains its ID, value, and `input`/`change` events. Direct
assignments to `value` and `selectedIndex` also update the displayed value.
Menus open below the trigger, and their text stays on one line. Triggers default
to a fixed 176px width; set `--select-width` on a `.ui-select` wrapper to customize.
The menu can grow wider to fit its options within the viewport.

Override `--select-surface`, `--select-border`, `--select-text`, `--select-muted`,
`--select-accent`, `--select-highlight`, and `--select-inner-shadow` for theming.
The selected option's checkmark uses `--select-accent`.

For dynamically inserted controls, import `initSelects` and call `initSelects(root)`
after rendering. Call `enhanceSelect(select)` to enhance an individual native
select. Initialization is idempotent. Without Popover support, controls stay native.
