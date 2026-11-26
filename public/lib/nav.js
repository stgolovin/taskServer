/** Header navigation: auth-dependent links and logout. */
export function createNav({ doc, client, dispatch, router }) {
  const root = doc.getElementById('user-nav');
  const admin = doc.getElementById('nav-admin');
  const profile = doc.getElementById('nav-profile');
  const logout = doc.getElementById('logout');

  function update(auth) {
    const user = auth.user;
    root.hidden = !user;
    admin.hidden = !user || user.role !== 'admin';
    profile.href = user ? `/users/${user.id}` : '/users/';
  }

  logout.addEventListener('click', async () => {
    try {
      await client.auth.logout();
    } catch {
      // Logging out locally is still the right outcome.
    }
    dispatch({ type: 'auth/clear' });
    await router.navigate('/login');
  });

  return { update };
}
