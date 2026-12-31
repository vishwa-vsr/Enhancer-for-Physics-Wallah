import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createChromeMock,
  createDom,
  cssModuleStubPlugin,
  loadCjs,
  loadCjsAsync,
  tick,
  waitFor,
  withJsdomGlobals,
  withMockLocalStorage,
} from './helpers.mjs';

test('SpeedTab loads saved snap points, cancels on Escape, saves once on Enter, and collapses when OFF', async () => {
  const mock = createChromeMock({ snapPoints: [0.8, 1.5, 2.0, 2.5], preferredSpeed: 1.0 });
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/popup.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (win, doc) => {
    const { h, render, initStore, SpeedTab } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { initStore } from './src/popup/store';
          import { SpeedTab } from './src/shared/features/settings/SpeedTab';
          export { h, render, initStore, SpeedTab };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin],
    });

    await initStore();
    const mount = doc.getElementById('app');
    render(h(SpeedTab, null), mount);
    try {
      const customizeBtn = await waitFor(() =>
        mount.querySelector('button[aria-label="Customize Speed Snap Points"]'),
      );
      customizeBtn.click();

      const pt1Input = await waitFor(() =>
        mount.querySelector('input[aria-label="Snap point 1 speed"]'),
      );
      assert.equal(pt1Input.value, '0.8', 'Saved snap point 0.8 should be loaded by initStore()');

      // Escape cancels edit without saving
      pt1Input.focus();
      pt1Input.value = '3.3';
      pt1Input.dispatchEvent(new win.Event('input', { bubbles: true }));
      await tick(10);
      pt1Input.dispatchEvent(
        new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await waitFor(() => pt1Input.value === '0.8');
      assert.equal(mock.sets.filter((s) => 'snapPoints' in s).length, 0);

      // Enter saves sorted snap points exactly once and updates the input value
      pt1Input.focus();
      pt1Input.value = '2.2';
      pt1Input.dispatchEvent(new win.Event('input', { bubbles: true }));
      await tick(10);
      pt1Input.dispatchEvent(
        new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await waitFor(() => mock.sets.filter((s) => 'snapPoints' in s).length === 1);
      assert.deepEqual(mock.sets.filter((s) => 'snapPoints' in s), [
        { snapPoints: [1.5, 2.0, 2.2, 2.5] },
      ]);
      await waitFor(() => pt1Input.value === '1.5');

      // Expected Player tab controls are present
      assert.ok(mount.querySelector('input[aria-label="Toggle Always Expand Speed Bar"]'));
      assert.ok(mount.querySelector('input[aria-label="Toggle Scroll to Adjust Speed"]'));
      const speedControlsCard = mount.querySelector('[aria-label="Speed Controls Settings"]');
      assert.ok(speedControlsCard, 'Speed Controls card must be present');
      assert.ok(speedControlsCard.querySelector('input[aria-label="Toggle Speed Keyboard Shortcuts"]'));
      assert.ok(speedControlsCard.querySelector('input[aria-label="Toggle Hold to Speed Up"]'));
      assert.deepEqual(
        [...mount.querySelectorAll('section[aria-label]')].map((el) => el.getAttribute('aria-label')),
        ['Speed Controls Settings', 'Smart Lecture Tools', 'PW Tools', 'Extra Controls'],
      );
      assert.ok(mount.querySelector('[aria-label="Smart Lecture Tools"]'));
      assert.ok((mount.textContent || '').includes('Scroll to Adjust Volume'));
      assert.ok((mount.textContent || '').includes('Auto-pause on Tab Switch'));

      // Master toggle turns Video Speed OFF, hides header buttons, and collapses the section
      const videoSpeedToggle = mount.querySelector('input[aria-label="Toggle Video Speed"]');
      assert.ok(videoSpeedToggle && mount.querySelector('button[aria-label="Reset speed"]'));
      videoSpeedToggle.checked = false;
      videoSpeedToggle.dispatchEvent(new win.Event('change', { bubbles: true }));
      await waitFor(() => !mount.querySelector('button[aria-label="Reset speed"]'));
      assert.equal(mount.querySelector('button[aria-label="Customize Speed Snap Points"]'), null);
      assert.deepEqual(mock.sets.filter((s) => 'videoSpeedEnabled' in s), [
        { videoSpeedEnabled: false },
      ]);
      const hiddenParent = pt1Input.closest('[aria-hidden="true"]');
      assert.ok(hiddenParent, 'Video Speed sub-options should collapse when switched OFF');
      assert.equal(
        mount.querySelector('input[aria-label="Toggle Speed Keyboard Shortcuts"]').closest('[aria-hidden="true"]'),
        null,
        'Speed Keyboard Shortcuts must stay visible when Video Speed is OFF',
      );
      assert.equal(
        mount.querySelector('input[aria-label="Toggle Hold to Speed Up"]').closest('[aria-hidden="true"]'),
        null,
        'Hold to Speed Up must stay visible when Video Speed is OFF',
      );
    } finally {
      render(null, mount);
    }
  });
});

test('Dashboard DisplayMenu Escape order, portal pointerdown safety, persistence, and auto-close', async () => {
  const mock = createChromeMock();
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/dashboard.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (win, doc) => {
    const { h, render, DisplayMenu, currentDisplaySettings } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { DisplayMenu } from './src/dashboard/components/DisplayMenu';
          import { currentDisplaySettings } from './src/dashboard/store';
          export { h, render, DisplayMenu, currentDisplaySettings };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin],
    });

    const mount = doc.getElementById('app');
    render(h(DisplayMenu, null), mount);
    try {
      const openDisplay = async () => {
        const trigger = await waitFor(() => mount.querySelector('button[aria-label="Display options"]'));
        await tick(20);
        trigger.click();
        await waitFor(() => mount.querySelector('button[aria-label="Grouping"]'));
      };
      const openGrouping = async () => {
        const btn = mount.querySelector('button[aria-label="Grouping"]');
        assert.ok(btn);
        btn.click();
        return waitFor(() => doc.querySelector('[data-pwc-dropdown-menu="true"]'));
      };

      // 1. Escape inside portal closes ONLY the Grouping dropdown
      await openDisplay();
      const firstMenu = await openGrouping();
      const focusTarget = firstMenu.querySelector('[role="option"]') || firstMenu;
      focusTarget.dispatchEvent(
        new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await waitFor(() => !doc.querySelector('[data-pwc-dropdown-menu="true"]'));
      assert.ok(mount.querySelector('button[aria-label="Grouping"]'));

      // 2. Selecting "Label" persists to storage and auto-closes DisplayMenu
      for (const [labelText, expectedValue] of [
        ['Label', 'label'],
        ['Date', 'date'],
      ]) {
        if (!mount.querySelector('button[aria-label="Grouping"]')) {
          await openDisplay();
        }
        mock.sets.length = 0;
        const menu = await openGrouping();
        const opt = Array.from(menu.querySelectorAll('[role="option"]')).find((el) =>
          (el.textContent || '').includes(labelText),
        );
        assert.ok(opt, `${labelText} option not found`);
        opt.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
        assert.ok(
          doc.querySelector('[data-pwc-dropdown-menu="true"]'),
          `pointerdown on ${labelText} closed menu before click`,
        );
        opt.click();
        await waitFor(
          () =>
            currentDisplaySettings.value.groupBy === expectedValue &&
            !mount.querySelector('button[aria-label="Grouping"]'),
        );
        assert.ok(mock.sets.length > 0, `Selecting ${labelText} must persist to chrome.storage.local`);
        assert.equal(
          mock.sets[mock.sets.length - 1].pw_study_planner_data.displaySettings.today_only.groupBy,
          expectedValue,
        );
      }
    } finally {
      render(null, mount);
    }
  });
});

test('Dashboard Enhancer tab, sub-tab memory, collapsed label, and simplified Settings', async () => {
  const mock = createChromeMock({ extensionEnabled: true });
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/dashboard.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (_win, doc) => {
    const {
      h,
      render,
      App,
      POPUP_FEATURE_TABS,
      activeView,
      activeEnhancerTab,
      isSidebarCollapsed,
      subjects,
      chapters,
    } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { App } from './src/dashboard/App';
          import { POPUP_FEATURE_TABS } from './src/shared/features/settings/tabs';
          import {
            activeView,
            activeEnhancerTab,
            isSidebarCollapsed,
            subjects,
            chapters,
          } from './src/dashboard/store';
          export {
            h,
            render,
            App,
            POPUP_FEATURE_TABS,
            activeView,
            activeEnhancerTab,
            isSidebarCollapsed,
            subjects,
            chapters,
          };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [
        cssModuleStubPlugin,
        {
          name: 'png-dataurl',
          setup(build) {
            build.onLoad({ filter: /\.png$/ }, () => ({
              contents: 'export default "data:image/png;base64,";',
              loader: 'js',
            }));
          },
        },
      ],
    });

    assert.equal(POPUP_FEATURE_TABS.map((t) => t.label).join(','), 'Player,Focus,Media');

    const mount = doc.getElementById('app');
    render(h(App, null), mount);
    try {
      await waitFor(() => mount.querySelectorAll('aside button').length >= 3);
      assert.equal(activeView.value.type, 'today_only');
      assert.equal(activeEnhancerTab.value, 'player');

      const sidebarButtons = [...mount.querySelectorAll('aside button')];
      const labels = sidebarButtons.map((b) => (b.textContent || '').trim());
      assert.equal(labels[0], 'Enhancer');
      assert.ok(labels[1].includes('Today'));
      assert.ok(labels[2].startsWith('Tasks'));

      // Open Enhancer -> Player tab has Smart Lecture Tools
      sidebarButtons[0].click();
      await waitFor(() => mount.querySelectorAll('[role="tab"]').length === 3);
      assert.equal(
        [...mount.querySelectorAll('[role="tab"]')].map((t) => (t.textContent || '').trim()).join(','),
        'Player,Focus,Media',
      );
      assert.ok(mount.querySelector('[aria-label="Toggle Enhancer for PW"]'));
      const smartToolsCard = mount.querySelector('[aria-label="Smart Lecture Tools"]');
      assert.ok(smartToolsCard, 'Smart Lecture Tools must live on the Player tab');
      assert.ok(
        smartToolsCard.textContent.includes('Scroll to Adjust Volume'),
        'Scroll to Adjust Volume must live in Smart Lecture Tools',
      );
      const extraControlsCard = mount.querySelector('[aria-label="Extra Controls"]');
      assert.ok(extraControlsCard, 'Extra Controls must live on the Player tab');
      for (const label of [
        'Auto-pause on Tab Switch',
        'Auto-Skip Promo Ads',
        'Block Recorded Poll Popups',
        'Thin Progress Bar',
      ]) {
        assert.ok(extraControlsCard.textContent.includes(label), `${label} must live in Extra Controls`);
        assert.ok(
          !smartToolsCard.textContent.includes(label),
          `${label} must not stay in Smart Lecture Tools`,
        );
      }
      assert.ok(
        !extraControlsCard.textContent.includes('Scroll to Adjust Volume'),
        'Scroll to Adjust Volume must not stay in Extra Controls',
      );
      const pwToolsCard = mount.querySelector('[aria-label="PW Tools"]');
      assert.ok(pwToolsCard, 'PW Tools must live on the Player tab');
      for (const label of ['Native Browser PDF Viewer', 'Open DPP in New Tab', 'PW Dark Mode']) {
        assert.ok(pwToolsCard.textContent.includes(label), `${label} must live in PW Tools`);
        assert.ok(
          !smartToolsCard.textContent.includes(label),
          `${label} must not stay in Smart Lecture Tools`,
        );
      }

      // Switch to Focus tab (Player cards absent), navigate to Tasks, return -> Focus stays active
      mount.querySelectorAll('[role="tab"]')[1].click();
      await waitFor(() => activeEnhancerTab.value === 'focus');
      assert.equal(mount.querySelector('[aria-label="Smart Lecture Tools"]'), null);
      assert.equal(mount.querySelector('[aria-label="PW Tools"]'), null);
      assert.equal(mount.querySelector('[aria-label="Extra Controls"]'), null);
      const tasksBtn = [...mount.querySelectorAll('aside button')].find((b) =>
        (b.textContent || '').trim().startsWith('Tasks'),
      );
      assert.ok(tasksBtn, 'Tasks sidebar button missing');
      tasksBtn.click();
      await waitFor(() => activeView.value.type === 'today');
      mount.querySelectorAll('aside button')[0].click();
      await waitFor(() => mount.querySelectorAll('[role="tab"]').length === 3);
      assert.equal(activeEnhancerTab.value, 'focus');

      // Collapse sidebar keeps Enhancer aria-label; clicking Subject opens its chapter
      const collapseBtn = mount.querySelector('button[aria-label="Collapse sidebar"]');
      assert.ok(collapseBtn);
      collapseBtn.click();
      await waitFor(() => isSidebarCollapsed.value === true);
      assert.equal(mount.querySelectorAll('aside button')[0].getAttribute('aria-label'), 'Enhancer');
      const expandBtn = mount.querySelector('button[aria-label="Expand sidebar"]');
      assert.ok(expandBtn);
      expandBtn.click();
      await waitFor(() => isSidebarCollapsed.value === false);

      subjects.value = [{ id: 'sub_1', name: 'Physics', createdAt: 1 }];
      chapters.value = [{ id: 'chap_1', name: 'Kinematics', subjectId: 'sub_1', createdAt: 1 }];
      const physicsRow = await waitFor(() =>
        [...mount.querySelectorAll('aside span')].find((el) => el.textContent === 'Physics'),
      );
      physicsRow.click();
      await waitFor(() => activeView.value.type === 'chapter');
      assert.equal(activeView.value.subjectId, 'sub_1');
      assert.equal(activeView.value.chapterId, 'chap_1');

      // Settings view has no tabs or master switch
      const settingsBtn = [...mount.querySelectorAll('aside button')].find((b) =>
        (b.textContent || '').includes('Settings'),
      );
      assert.ok(settingsBtn);
      settingsBtn.click();
      await waitFor(() => (mount.textContent || '').includes('Appearance'));
      assert.equal(mount.querySelectorAll('[role="tab"]').length, 0);
      assert.equal(mount.querySelector('[aria-label="Toggle Enhancer for PW"]'), null);
      assert.ok((mount.textContent || '').includes('Storage & Data'));
    } finally {
      render(null, mount);
    }
  });
});

test('responsive sidebar preference isolation (including reading saved true on boot)', async () => {
  await withMockLocalStorage({ pw_sidebar_collapsed: 'false' }, (map) => {
    const store = loadCjs('src/dashboard/store.ts');
    assert.equal(store.isSidebarCollapsed.value, false);

    store.syncViewportMode('medium');
    assert.equal(store.isSidebarCollapsed.value, true);
    assert.equal(map.get('pw_sidebar_collapsed'), 'false');
    store.toggleSidebarCollapsed();
    assert.equal(store.isSidebarCollapsed.value, false);
    assert.equal(map.get('pw_sidebar_collapsed'), 'false');

    store.syncViewportMode('mobile');
    assert.equal(store.isMobileSidebarOpen.value, false);
    store.toggleSidebarCollapsed();
    assert.equal(store.isMobileSidebarOpen.value, true);
    store.setSidebarCollapsed(true);
    assert.equal(store.isMobileSidebarOpen.value, false);
    store.setSidebarCollapsed(false);
    assert.equal(store.isMobileSidebarOpen.value, true);
    assert.equal(map.get('pw_sidebar_collapsed'), 'false');

    store.syncViewportMode('desktop');
    assert.equal(store.isSidebarCollapsed.value, false);
    store.toggleSidebarCollapsed();
    assert.equal(map.get('pw_sidebar_collapsed'), 'true');
    store.syncViewportMode('medium');
    store.toggleSidebarCollapsed();
    store.syncViewportMode('mobile');
    store.toggleSidebarCollapsed();
    store.syncViewportMode('desktop');
    assert.equal(store.isSidebarCollapsed.value, true);
    assert.equal(map.get('pw_sidebar_collapsed'), 'true');
  });

  // Reloading a fresh store instance with saved 'true' must boot collapsed
  await withMockLocalStorage({ pw_sidebar_collapsed: 'true' }, () => {
    const store = loadCjs('src/dashboard/store.ts');
    assert.equal(store.isSidebarCollapsed.value, true);
  });
});

test('Dashboard Today tab filtering, group contents, layout persistence, and isolation', async () => {
  await withMockLocalStorage({}, async (map) => {
    const {
      tasks,
      activeView,
      filteredTasks,
      groupedTasks,
      currentDisplaySettings,
      setViewLayout,
      rescheduleTasks,
      collapsedGroups,
      toggleGroupCollapsed,
      getLocalDateStr,
      getLocalTomorrowStr,
      isTaskPendingForToday,
    } = loadCjs('src/dashboard/store.ts');

    const todayStr = getLocalDateStr();
    const tomorrowStr = getLocalTomorrowStr();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = getLocalDateStr(yesterday);

    const makeTask = (id, overrides = {}) => ({
      id,
      title: id,
      completed: false,
      tags: [],
      subjectId: 's1',
      chapterId: 'c1',
      createdAt: 1,
      ...overrides,
    });

    tasks.value = [
      makeTask('t_overdue', { dueDate: yesterdayStr, createdAt: 1 }),
      makeTask('t_today', { dueDate: todayStr, createdAt: 2 }),
      makeTask('t_inbox_today', { dueDate: todayStr, subjectId: '', chapterId: '', createdAt: 3 }),
      makeTask('t_tomorrow', { dueDate: tomorrowStr, createdAt: 4 }),
      makeTask('t_undated', { createdAt: 5 }),
      makeTask('t_done_future_today', { completed: true, dueDate: tomorrowStr, completedDate: todayStr, createdAt: 6 }),
      makeTask('t_done_overdue_today', { completed: true, dueDate: yesterdayStr, completedDate: todayStr, createdAt: 7 }),
      makeTask('t_done_yesterday', { completed: true, dueDate: todayStr, completedDate: yesterdayStr, createdAt: 8 }),
    ];

    activeView.value = { type: 'today_only' };
    assert.deepEqual(filteredTasks.value.map((t) => t.id).sort(), [
      't_done_future_today',
      't_done_overdue_today',
      't_inbox_today',
      't_overdue',
      't_today',
    ]);
    assert.equal(tasks.value.filter((t) => isTaskPendingForToday(t, todayStr)).length, 3);

    const groups = groupedTasks.value;
    assert.deepEqual(groups.map((g) => g.id), ['__overdue__', `date_${todayStr}`]);
    assert.deepEqual(groups[0].tasks.map((t) => t.id), ['t_overdue']);
    assert.deepEqual(groups[1].tasks.map((t) => t.id).sort(), [
      't_done_future_today',
      't_done_overdue_today',
      't_inbox_today',
      't_today',
    ]);

    await setViewLayout('board');
    assert.equal(currentDisplaySettings.value.layout, 'board');
    activeView.value = { type: 'today' };
    assert.equal(currentDisplaySettings.value.layout, 'list');
    assert.ok(filteredTasks.value.some((t) => t.id === 't_tomorrow'));

    await rescheduleTasks(['t_overdue'], '');
    assert.equal(tasks.value.find((t) => t.id === 't_overdue').dueDate, yesterdayStr);
    await rescheduleTasks(['t_overdue'], tomorrowStr);
    assert.equal(tasks.value.find((t) => t.id === 't_overdue').dueDate, tomorrowStr);
    assert.equal(tasks.value.find((t) => t.id === 't_today').dueDate, todayStr);
    assert.equal(tasks.value.find((t) => t.id === 't_undated').dueDate, undefined);

    activeView.value = { type: 'today_only' };
    await toggleGroupCollapsed('__overdue__');
    assert.deepEqual(collapsedGroups.value.today_only, ['__overdue__']);
    activeView.value = { type: 'today' };
    assert.equal(collapsedGroups.value.today?.includes('__overdue__'), undefined);
    assert.deepEqual(collapsedGroups.value.today_only, ['__overdue__']);
    activeView.value = { type: 'today_only' };
    await toggleGroupCollapsed('__overdue__');
    assert.equal(collapsedGroups.value.today_only, undefined);

    const saved = JSON.parse(map.get('pw_study_planner_data'));
    assert.equal(saved.displaySettings.today_only.layout, 'board');
    assert.equal(saved.tasks.find((t) => t.id === 't_overdue').dueDate, tomorrowStr);
  });
});

test('Dashboard Description parser, checklist toggle, Enter continuation, and formatting offsets', () => {
  const {
    parseInlineTokens,
    parseDescriptionBlocks,
    getChecklistProgress,
    toggleCheckboxLine,
    handleListEnter,
    applyDescriptionFormat,
  } = loadCjs('src/dashboard/utils/description.ts');

  const inline = parseInlineTokens('See https://a.com/x*y*z, **bold**, *ital*, and 2 * 3 * 4');
  assert.deepEqual(inline[1], {
    type: 'link',
    href: 'https://a.com/x*y*z',
    trailing: ',',
  });
  assert.ok(inline.some((t) => t.type === 'bold' && t.value === 'bold'));
  assert.ok(inline.some((t) => t.type === 'italic' && t.value === 'ital'));
  assert.ok(inline.some((t) => t.type === 'text' && t.value.includes('2 * 3 * 4')));

  const sample = ['## Plan', '- [x] Q1', '- [ ] Q2', '- note', '1. step one', '', 'plain'].join('\n');
  const blocks = parseDescriptionBlocks(sample);
  assert.equal(
    blocks.map((b) => b.type).join(','),
    'heading,checkbox,checkbox,bullet,number,empty,paragraph',
  );
  assert.equal(blocks[0].level, 2);
  assert.equal(blocks[0].text, 'Plan');
  assert.equal(blocks[1].checked, true);
  assert.equal(blocks[2].checked, false);
  assert.equal(blocks[4].marker, '1');

  assert.deepEqual(getChecklistProgress(sample), { done: 1, total: 2 });
  assert.equal(getChecklistProgress('plain text only'), null);

  assert.equal(
    toggleCheckboxLine(sample, 2),
    ['## Plan', '- [x] Q1', '- [x] Q2', '- note', '1. step one', '', 'plain'].join('\n'),
  );
  assert.equal(
    toggleCheckboxLine(sample, 1),
    ['## Plan', '- [ ] Q1', '- [ ] Q2', '- note', '1. step one', '', 'plain'].join('\n'),
  );

  assert.deepEqual(handleListEnter('1. first', 8, 8), { value: '1. first\n2. ', cursor: 12 });
  assert.deepEqual(handleListEnter('- [x] done', 10, 10), { value: '- [x] done\n- [ ] ', cursor: 17 });
  assert.deepEqual(handleListEnter('- item\n- ', 9, 9), { value: '- item\n', cursor: 7 });
  assert.equal(handleListEnter('- item', 0, 0), null);
  assert.equal(handleListEnter('2. second', 1, 1), null);

  assert.equal(applyDescriptionFormat('- a\n\n- b', 0, 8, 'number').value, '1. a\n\n2. b');
  const converted = applyDescriptionFormat('- a\n- b', 0, 7, 'checkbox');
  assert.equal(converted.value, '- [ ] a\n- [ ] b');
  assert.equal(applyDescriptionFormat(converted.value, 0, converted.value.length, 'checkbox').value, 'a\nb');
  assert.equal(applyDescriptionFormat('a\nb', 0, 3, 'bullet').value, '- a\n- b');
  assert.equal(applyDescriptionFormat('title', 0, 5, 'heading').value, '## title');

  const bolded = applyDescriptionFormat('hello world', 6, 11, 'bold');
  assert.deepEqual(bolded, { value: 'hello **world**', selStart: 8, selEnd: 13 });
  assert.deepEqual(applyDescriptionFormat(bolded.value, 8, 13, 'bold'), {
    value: 'hello world',
    selStart: 6,
    selEnd: 11,
  });
  const ital = applyDescriptionFormat('hello world', 6, 11, 'italic');
  assert.deepEqual(ital, { value: 'hello *world*', selStart: 7, selEnd: 12 });
});

test('DescriptionView checkbox square toggles without bubbling, while text clicks bubble to expand', async () => {
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>');

  await withJsdomGlobals(dom, {}, async (win, doc) => {
    const { h, render, DescriptionView } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { DescriptionView } from './src/dashboard/components/DescriptionView';
          export { h, render, DescriptionView };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin],
    });

    const mount = doc.getElementById('app');
    let toggledLine = -1;
    let wrapperClicks = 0;

    render(
      h(
        'div',
        { id: 'note-wrapper', onClick: () => { wrapperClicks += 1; } },
        h(DescriptionView, {
          text: '**Target:** Read chapter\n- [ ] Solve exercises',
          onToggleCheckbox: (idx) => { toggledLine = idx; },
        }),
      ),
      mount,
    );

    const checkbox = await waitFor(() => mount.querySelector('input[type="checkbox"]'));
    const labelText = [...mount.querySelectorAll('span')].find(
      (el) => el.textContent === 'Solve exercises',
    );
    assert.ok(labelText, 'Expected checklist item text');

    labelText.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(wrapperClicks, 1, 'Clicking checklist text should bubble up to expand the note');
    assert.equal(toggledLine, -1, 'Clicking checklist text should not toggle the checkbox');

    checkbox.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(wrapperClicks, 1, 'Clicking checkbox square should not bubble up to expand/collapse');
    checkbox.dispatchEvent(new win.Event('change', { bubbles: true }));
    assert.equal(toggledLine, 1, 'Changing checkbox square should toggle line index 1');
  });
});

test('FocusTab removes Hide Time Display and SpeedTab has side-by-side Time Display dropdown + toggle', async () => {
  const mock = createChromeMock({ timeDisplayEnabled: true, timeDisplayMode: 'default-simple' });
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/popup.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (win, doc) => {
    const { h, render, initStore, timeDisplayEnabled, timeDisplayMode, FocusTab, SpeedTab } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { initStore, timeDisplayEnabled, timeDisplayMode } from './src/popup/store';
          import { FocusTab } from './src/shared/features/settings/FocusTab';
          import { SpeedTab } from './src/shared/features/settings/SpeedTab';
          export { h, render, initStore, timeDisplayEnabled, timeDisplayMode, FocusTab, SpeedTab };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin],
    });

    await initStore();
    const mount = doc.getElementById('app');

    // FocusTab must NOT contain Hide Time Display
    render(h(FocusTab, null), mount);
    try {
      await waitFor(() => (mount.textContent || '').includes('Hide Timeline Line'));
      assert.equal((mount.textContent || '').includes('Hide Time Display'), false);
      assert.equal(mount.querySelector('input[aria-label="Toggle Hide Time Display"]'), null);
    } finally {
      render(null, mount);
    }

    // SpeedTab -> Smart Lecture Tools must contain Time Display dropdown + toggle side-by-side
    render(h(SpeedTab, null), mount);
    try {
      const smartTools = await waitFor(() => mount.querySelector('[aria-label="Smart Lecture Tools"]'));
      assert.ok((smartTools.textContent || '').includes('Time Display'));
      assert.equal((smartTools.textContent || '').includes('Lecture Finish Time'), false);
      assert.equal(smartTools.querySelector('input[aria-label="Toggle Lecture Finish Time"]'), null);

      const trigger = smartTools.querySelector('button[aria-label="Time Display Mode"]');
      assert.ok(trigger, 'Time Display Mode dropdown button must be present');
      assert.equal(trigger.disabled, false);

      const toggle = smartTools.querySelector('input[aria-label="Toggle Time Display"]');
      assert.ok(toggle, 'Time Display toggle switch must be present');
      assert.equal(toggle.checked, true);

      const rowControls = trigger.closest('.rowControls') || trigger.parentElement?.parentElement;
      assert.ok(rowControls?.contains(toggle), 'Dropdown and toggle must sit side-by-side in the same row');

      trigger.click();
      const menu = await waitFor(() => doc.querySelector('[data-pwc-dropdown-menu="true"]'));
      const optionLabels = [...menu.querySelectorAll('[role="option"]')].map((el) => (el.textContent || '').trim());
      assert.deepEqual(optionLabels, [
        'None',
        'Default',
        'Default + Simple',
        'Default + Detailed',
        'Simple',
        'Detailed',
      ]);

      mock.sets.length = 0;
      const detailedOpt = [...menu.querySelectorAll('[role="option"]')].find(
        (el) => (el.textContent || '').trim() === 'Detailed',
      );
      assert.ok(detailedOpt);
      detailedOpt.click();
      await waitFor(() => timeDisplayMode.value === 'detailed');
      assert.deepEqual(
        mock.sets.filter((s) => 'timeDisplayMode' in s),
        [{ timeDisplayMode: 'detailed' }],
      );

      // Turning toggle OFF disables the dropdown while keeping it visible with saved preset
      mock.sets.length = 0;
      toggle.checked = false;
      toggle.dispatchEvent(new win.Event('change', { bubbles: true }));
      await waitFor(() => timeDisplayEnabled.value === false && trigger.disabled === true);
      assert.ok((trigger.textContent || '').includes('Detailed'));
      assert.deepEqual(
        mock.sets.filter((s) => 'timeDisplayEnabled' in s),
        [{ timeDisplayEnabled: false }],
      );

      // Turning toggle back ON re-enables the dropdown
      mock.sets.length = 0;
      toggle.checked = true;
      toggle.dispatchEvent(new win.Event('change', { bubbles: true }));
      await waitFor(() => timeDisplayEnabled.value === true && trigger.disabled === false);
      assert.deepEqual(
        mock.sets.filter((s) => 'timeDisplayEnabled' in s),
        [{ timeDisplayEnabled: true }],
      );
      await tick(25);
    } finally {
      render(null, mount);
      await tick(25);
    }
  });
});

test('FocusTab Distraction Cleaners shows the 4 new left-bar hide switches unchecked at the bottom and saves toggles', async () => {
  const mock = createChromeMock();
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/popup.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (win, doc) => {
    const { h, render, initStore, FocusTab, validateSettingsString } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { initStore } from './src/popup/store';
          import { FocusTab } from './src/shared/features/settings/FocusTab';
          import { validateSettingsString } from './src/shared/storage';
          export { h, render, initStore, FocusTab, validateSettingsString };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin],
    });

    await initStore();
    const mount = doc.getElementById('app');
    render(h(FocusTab, null), mount);
    try {
      const card = await waitFor(() => mount.querySelector('section[aria-label="Distraction Cleaners"]'));
      const inputs = [...card.querySelectorAll('input[type="checkbox"]')];
      const labels = inputs.map((el) => el.getAttribute('aria-label'));
      assert.deepEqual(labels.slice(-4), [
        'Toggle Hide Play / Pause',
        'Toggle Hide Rewind 10s',
        'Toggle Hide Fast Forward 10s',
        'Toggle Hide Volume',
      ]);
      for (const input of inputs.slice(-4)) {
        assert.equal(input.checked, false, `Expected ${input.getAttribute('aria-label')} to default OFF`);
      }

      mock.sets.length = 0;
      const playPauseToggle = inputs[inputs.length - 4];
      const volumeToggle = inputs[inputs.length - 1];
      playPauseToggle.checked = true;
      playPauseToggle.dispatchEvent(new win.Event('change', { bubbles: true }));
      volumeToggle.checked = true;
      volumeToggle.dispatchEvent(new win.Event('change', { bubbles: true }));
      await waitFor(
        () =>
          mock.sets.some((s) => s.hidePlayPause === true) &&
          mock.sets.some((s) => s.hideVolume === true),
      );

      const backup = validateSettingsString(
        JSON.stringify({
          app: 'Enhancer for Physics Wallah',
          settings: {
            hidePlayPause: true,
            hideRewind: false,
            hideForward: true,
            hideVolume: true,
          },
        }),
      );
      assert.equal(backup.valid, true, backup.error || 'Expected backup with 4 new hide keys to be valid');
      assert.equal(backup.count, 4);
      await tick(25);
    } finally {
      render(null, mount);
      await tick(25);
    }
  });
});
