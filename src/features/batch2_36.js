// Feature 36: feat: implement role-based access control
export const RBAC = {
  roles: {
    admin: ['read', 'write', 'delete', 'manage'],
    editor: ['read', 'write'],
    viewer: ['read'],
    guest: []
  },
  checkPermission: (role, action) => {
    return roles[role] && roles[role].includes(action);
  }
};