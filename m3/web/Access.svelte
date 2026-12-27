<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Person, Invite, Translate, Campaign } from './src/models';
  import { sessionChanges } from './src/session.js';
  let {t, user = null, view, campaign = null, invites = [], token = null, invitation = null, list = [], gameTypes = [], signal, denied}: {
    t: Translate; user?: {id:number} | null; view: string; campaign?: Campaign | null;
    invites?: Invite[]; token?: string | null; invitation?: {campaignName:string; role:string} | null;
    list?: Person[]; gameTypes?: string[]; signal: AbortSignal; denied: () => void;
  } = $props();
  let people = $state.raw<Person[]>([]);
  let links = $state.raw<Invite[]>([]);
  $effect(() => { links = invites; });
  let busy = $state(false);
  let error = $state('');
  let temporary = $state<{email: string, password: string} | null>(null);
  const locked = $derived(busy || !!temporary);
  const members = $derived('campaigns/' + campaign?.id + '/admin/members');
  const owner = $derived(campaign?.role === 'owner');

  $effect(() => { people = list; });

  type Submission = SubmitEvent & {currentTarget: HTMLFormElement};
  type Reply = {
    ok?: boolean; mustChangePassword?: boolean; temporaryPassword?: string;
    campaign?: {id:number}; campaignId?: number; members?: Person[]; users?: Person[]; invites?: Invite[];
  };
  async function send(path: string, method: string, body: object, accept: (reply: Reply) => boolean) {
    if (busy || signal.aborted) return;
    busy = true;
    error = '';
    try {
      const response = await fetch('/api/' + path, {
        method, signal, redirect:'error', cache:'no-store',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
      });
      if (signal.aborted) return;
      if (!response.ok) {
        if (response.status === 409) error = 'stale';
        else if (response.status === 429) error = 'throttled';
        else if (view === 'login' && response.status === 401) error = 'login';
        else if (view === 'rotation' && response.status === 401) error = 'current';
        else if ([401,403,404].includes(response.status)) denied();
        else error = 'failed';
        return;
      }
      const data = await response.json();
      if (!signal.aborted && !accept(data)) error = 'failed';
    } catch {
      if (!signal.aborted) error = 'failed';
    } finally {
      busy = false;
    }
  }

  function formValues(e: Submission): Record<string, string> {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    return Object.fromEntries(Array.from(fields, ([key, value]) => {
      if (typeof value !== 'string') throw new TypeError('Expected text field');
      return [key, value] as const;
    }));
  }

  function authenticate(e: Submission) {
    const fields = formValues(e);
    if (view === 'rotation' && (new TextEncoder().encode(fields.newPassword).length > 72
      || fields.newPassword === fields.currentPassword)) {
      error = 'password';
      return;
    }
    send(view === 'login' ? 'auth/login' : 'auth/change-password', 'POST', fields, data => {
      if (data.ok !== true) return false;
      sessionChanges?.postMessage(null);
      location.replace(token ? '/invite/' + token : data.mustChangePassword ? '/change-password' : '/dashboard');
      return true;
    });
  }

  function createCampaign(e: Submission) {
    const {name, gameType} = formValues(e);
    send('campaigns', 'POST', {mode:'local', name:name.trim(), gameType}, data => {
      if (!Number.isSafeInteger(data.campaign?.id)) return false;
      location.assign('/dashboard');
      return true;
    });
  }

  const nextRole = (person: Person) => person.role === 'player' ? 'gm' : 'player';

  function updateMembers(method: string, values: Record<string, unknown>, form?: HTMLFormElement) {
    send(members, method, values, data => {
      if (data.ok !== true || !Array.isArray(data.members)) return false;
      if (values.role === 'owner' || method === 'DELETE') {
        // The current role or the set of active links may have changed.
        location.reload();
        return true;
      }
      people = data.members;
      form?.reset();
      return true;
    });
  }

  function groupsOf(person: Person): string[] | null {
    try {
      const groups = JSON.parse(person.groups ?? '[]');
      if (Array.isArray(groups) && groups.every(item => typeof item === 'string')) return groups;
    } catch { /* Preserve unsupported legacy values. */ }
    return null;
  }

  function addGroup(event: Submission, person: Person, groups: string[]) {
    const group = formValues(event).group.trim();
    if (group && !groups.includes(group))
      updateMembers('PATCH', {userId:person.userId, expectedGroups:person.groups, groups:[...groups, group]}, event.currentTarget);
  }

  function invite(method: string, body: object) {
    if (!campaign) return;
    send('campaigns/' + campaign.id + '/admin/invites', method, body, data => {
      if (!Array.isArray(data.invites)) return false;
      links = data.invites;
      return true;
    });
  }

  function acceptInvite() {
    send('invites/' + token, 'POST', {}, data => {
      if (!Number.isSafeInteger(data.campaignId)) return false;
      location.replace('/dashboard');
      return true;
    });
  }

  function createAccount(e: Submission) {
    const form = e.currentTarget;
    const values = formValues(e);
    if (locked) return;
    send('admin/users', 'POST', values, data => {
      if (!Array.isArray(data.users) || !data.temporaryPassword) return false;
      people = data.users;
      temporary = {email:values.email, password:data.temporaryPassword};
      form.reset();
      return true;
    });
  }

  function patchAccount(person: Person, action: string, values: object, message: string) {
    if (locked || !confirm(message + ' ' + person.email)) return;
    send('admin/users', 'PATCH', {action, userId:person.id, ...values}, data => {
      if (!Array.isArray(data.users)) return false;
      if (action === 'reset-password') {
        if (!data.temporaryPassword) return false;
        temporary = {email:person.email, password:data.temporaryPassword};
      }
      people = data.users;
      return true;
    });
  }
</script>

{#snippet warning()}
  {#if error}
    <p role="alert">
      {#if error === 'login'}{t('Incorrect email or password.', 'Неверный адрес или пароль.')}
      {:else if error === 'current'}{t('Current password is incorrect.', 'Текущий пароль неверен.')}
      {:else if error === 'password'}{t('Choose a different password of at most 72 UTF-8 bytes.', 'Выберите другой пароль длиной до 72 байт в UTF-8.')}
      {:else if error === 'stale'}
        {t('The data changed. Reload and check before retrying.', 'Данные изменились. Обновите страницу и проверьте данные перед повторной попыткой.')}
        <button type="button" onclick={() => location.reload()}>{t('Reload','Обновить')}</button>
      {:else if error === 'throttled'}{t('Too many attempts. Try again later.', 'Слишком много попыток. Попробуйте позже.')}
      {:else}{t('Could not confirm the change. Check your data before retrying.', 'Не удалось подтвердить изменение. Проверьте данные перед повторной попыткой.')}{/if}
    </p>
  {/if}
{/snippet}

{#if view === 'login'}
  <section class="access">
    <h1>{t('Sign in','Вход')}</h1>
    <form class="card" id="login" method="post" onsubmit={authenticate}>
      <label>{t('Email or username','Почта или имя пользователя')}<input class="input" required name="login" maxlength="254" autocomplete="username" /></label>
      <label>{t('Password','Пароль')}<input class="input" required name="password" type="password" autocomplete="current-password" /></label>
      {@render warning()}
      <button class="btn" disabled={busy}>{t('Sign in','Войти')}</button>
    </form>
  </section>
{:else if view === 'rotation'}
  <section class="access">
    <h1>{t('Change password','Смена пароля')}</h1>
    <form class="card" id="rotation" method="post" onsubmit={authenticate}>
      <label>{t('Current password','Текущий пароль')}<input class="input" required name="currentPassword" type="password" autocomplete="current-password" /></label>
      <label>{t('New password','Новый пароль')}<input class="input" required name="newPassword" type="password" autocomplete="new-password" minlength="12" aria-describedby="limits" /></label>
      <p id="limits">{t('At least 12 characters, up to 72 UTF-8 bytes.','От 12 символов до 72 байт в UTF-8.')}</p>
      {@render warning()}
      <button class="btn" disabled={busy}>{t('Change password','Сменить пароль')}</button>
    </form>
  </section>
{:else if view === 'create'}
  <h2>{t('New local campaign','Новая локальная кампания')}</h2>
  <form id="create-campaign" class="setup" method="post" onsubmit={createCampaign}>
    <label>{t('Campaign name','Название кампании')}<input class="input" name="name" required pattern=".*\S.*" /></label>
    <label>{t('Game system','Игровая система')}
      <select class="select" name="gameType">{#each gameTypes as game (game)}<option value={game} selected={game==='Custom'}>{game}</option>{/each}</select>
    </label>
    <button class="btn" disabled={busy}>{t('Create campaign','Создать кампанию')}</button>
  </form>
  {@render warning()}
{:else if view === 'invite' && invitation}
  <section class="access">
    <h1>{invitation.campaignName}</h1>
    <p>{t('Invited as','Ваша роль')} · {invitation.role === 'gm' ? t('GM','Мастер') : t('Player','Игрок')}</p>
    {@render warning()}
    <button disabled={busy} onclick={acceptInvite}>{t('Accept invitation','Принять приглашение')}</button>
    <a href={resolve('/dashboard')}>{t('Cancel','Отмена')}</a>
  </section>
{:else if view === 'members' && campaign}
  <strong>{campaign.name}</strong>
  <h1>{t('Members','Участники')}</h1>
  <form id="add-member" class="setup" method="post" onsubmit={e => updateMembers('POST', formValues(e), e.currentTarget)}>
    <label>{t('Existing account email','Почта существующего аккаунта')}<input type="email" name="email" required /></label>
    <label>{t('Role','Роль')}
      <select name="role">
        <option value="player">{t('Player','Игрок')}</option>
        {#if owner}<option value="gm">{t('GM','Мастер')}</option>{/if}
      </select>
    </label>
    <button disabled={busy}>{t('Add member','Добавить')}</button>
  </form>
  {@render warning()}
  {#each people as person (person.userId)}
    <article class="member" data-user-id={person.userId}>
      <div><strong>{person.name}</strong> · {person.role === 'owner' ? t('Owner','Владелец') : person.role === 'gm' ? t('GM','Мастер') : t('Player','Игрок')}
      <footer>{person.email}</footer></div>
      {#if owner && ['player','gm'].includes(person.role ?? '')}
        <button disabled={busy} data-role={nextRole(person)} onclick={() => updateMembers('PATCH', {userId:person.userId, role:nextRole(person)})}>
          {nextRole(person) === 'gm' ? t('Make GM','Назначить мастером') : t('Make player','Назначить игроком')}
        </button>
        <button disabled={busy} data-transfer onclick={() => {
          if (confirm(t('Transfer ownership and become a GM?','Передать кампанию и стать мастером?') + ' ' + person.email))
            updateMembers('PATCH', {userId:person.userId, role:'owner'});
        }}>{t('Transfer ownership','Передать владение')}</button>
      {/if}
      {#if person.role === 'player' || (owner && person.role === 'gm')}
        {const groups = $derived(groupsOf(person))}
        <button disabled={busy} data-remove onclick={() => {
          if (confirm(t('Remove member from this campaign?','Исключить участника из кампании?') + ' ' + person.email))
            updateMembers('DELETE', {userId:person.userId});
        }}>{t('Remove','Исключить')}</button>
        {#if groups}
          <details>
            <summary>{t('Groups','Группы')} · {groups.length}</summary>
            {#each groups as group, index (index)}
              <button disabled={busy} onclick={() => updateMembers('PATCH', {
                userId: person.userId, expectedGroups:person.groups, groups: groups.filter((_, i) => i !== index)
              })}>{t('Remove from','Исключить из')} «{group}» ×</button>
            {/each}
            <form method="post" onsubmit={e => addGroup(e, person, groups)}>
              <label>{t('Group name','Название группы')}<input name="group" required /></label>
              <button disabled={busy}>{t('Add to group','Добавить в группу')}</button>
            </form>
          </details>
        {/if}
      {/if}
    </article>
  {/each}
  <h2>{t('Invitations','Приглашения')}</h2>
  <form id="create-invite" method="post" class="setup" onsubmit={e => invite('POST', formValues(e))}>
    <label>{t('Role','Роль')}
      <select name="role">
        <option value="player">{t('Player','Игрок')}</option>
        {#if owner}<option value="gm">{t('GM','Мастер')}</option>{/if}
      </select>
    </label>
    <button disabled={busy}>{t('Create one-time link','Создать одноразовую ссылку')}</button>
  </form>
  {#each links as link (link.id)}
    <div class="member">
      <div>{link.role === 'gm' ? t('GM','Мастер') : t('Player','Игрок')}
        <footer>{link.createdByName} · {link.createdAt} UTC</footer>
      </div>
      {#if link.acceptedAt}
        {t('Accepted','Принято')}
      {:else if link.revokedAt}
        {t('Revoked','Отозвано')}
      {:else}
        <label>{t('Invitation link','Ссылка для приглашения')}
          <input readonly value={location.origin + '/invite/' + link.token} onfocus={e => e.currentTarget.select()} />
        </label>
        <button disabled={busy} onclick={() => invite('DELETE', {inviteId:link.id})}>{t('Revoke','Отозвать')}</button>
      {/if}
    </div>
  {/each}
{:else if view === 'accounts'}
  <h1>{t('Accounts','Аккаунты')}</h1>
  <form id="create-account" class="setup" method="post" onsubmit={createAccount}>
    <label>{t('Name','Имя')}<input name="name" required /></label>
    <label>{t('Email','Почта')}<input type="email" name="email" required /></label>
    <button disabled={locked}>{t('Create account','Создать аккаунт')}</button>
  </form>
  {@render warning()}
  {#if temporary}
    <div class="member" role="status">
      <div>{t('Temporary password','Временный пароль')} {temporary.email} <code data-password>{temporary.password}</code></div>
      <button onclick={() => temporary = null}>{t('Dismiss','Скрыть')}</button>
    </div>
  {/if}
  {#each people as person (person.id)}
    <article class="member" data-account={person.id}>
      <div><strong>{person.name}</strong><footer>{person.email}</footer></div>
      {#if person.isAdmin}<small>{t('Administrator','Администратор')}</small>{/if}
      {#if person.disabled}<small>{t('Disabled','Заблокирован')}</small>{/if}
      {#if person.mustChangePassword}<small>{t('Password change required','Требуется смена пароля')}</small>{/if}
      <details>
        <summary>{t('Manage account','Управление аккаунтом')}</summary>
        <form method="post" onsubmit={e => patchAccount(person, 'update-identity', formValues(e),
          t('Save name and email changes?', 'Сохранить изменения имени и почты?'))}>
          <label>{t('Name','Имя')}<input name="name" value={person.name} required /></label>
          <label>{t('Email','Почта')}<input type="email" name="email" value={person.email} required /></label>
          <button disabled={locked}>{t('Save','Сохранить')}</button>
        </form>
        {#if person.id === user?.id}
          <a href={resolve('/change-password')}>{t('Change my password','Сменить мой пароль')}</a>
        {:else}
          <div class="account-actions">
            <button disabled={locked} data-reset onclick={() => patchAccount(person, 'reset-password', {},
              t('Reset password and revoke sessions and API tokens?', 'Сбросить пароль, завершить сеансы и отозвать API-токены?'))}>
              {t('Reset password','Сбросить пароль')}
            </button>
            <button disabled={locked} data-disabled onclick={() => patchAccount(person, 'set-disabled', {disabled:!person.disabled},
              person.disabled ? t('Enable account?', 'Разблокировать аккаунт?') :
                t('Disable account and revoke sessions and API tokens?', 'Заблокировать аккаунт, завершить сеансы и отозвать API-токены?'))}>
              {person.disabled ? t('Enable','Разблокировать') : t('Disable','Заблокировать')}
            </button>
            <button disabled={locked} data-admin onclick={() => patchAccount(person, 'set-admin', {isAdmin:!person.isAdmin},
              person.isAdmin ? t('Remove global administrator access?', 'Отозвать права администратора сервера?') :
                t('Grant global administrator access?', 'Предоставить права администратора сервера?'))}>
              {person.isAdmin ? t('Remove administrator','Отозвать права администратора') : t('Make administrator','Назначить администратором')}
            </button>
          </div>
        {/if}
      </details>
    </article>
  {/each}
{/if}
