// Feature 60: docs: update user permissions documentation
export const USER_PERMISSIONS = {
  admin: {
    canRead: true,
    canWrite: true,
    canDelete: true,
    canManageUsers: true,
    canChangeSettings: true,
  },
  editor: {
    canRead: true,
    canWrite: true,
    canDelete: false,
    canManageUsers: false,
    canChangeSettings: false,
  },
  viewer: {
    canRead: true,
    canWrite: false,
    canDelete: false,
    canManageUsers: false,
    canChangeSettings: false,
  },
  guest: {
    canRead: true,
    canWrite: false,
    canDelete: false,
    canManageUsers: false,
    canChangeSettings: false,
  },
};