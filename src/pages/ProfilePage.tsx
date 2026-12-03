import React, { useState } from 'react';
import { User, Lock, LogOut, ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../utils/api';
import { triggerBackNavigation } from '../utils/backNavigation';
import type { UserProfile } from '../types';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';

const AVATAR_COLORS = ['#8b5cf6', '#3b82f6', '#10b981', '#06b6d4', '#ec4899', '#f59e0b'];

export function ProfilePage() {
  const { user, setUser, logout } = useAuth();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [avatarColor, setAvatarColor] = useState(user?.avatarColor || '#8b5cf6');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  if (!user) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, email, avatarColor }),
      });
      setUser(res.user);
      showToast('Profile updated!', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      showToast('New passwords do not match.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: user.hasPassword ? currentPassword : undefined,
          newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Password updated successfully!', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={triggerBackNavigation}
            className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div
            className="h-12 w-12 rounded-2xl flex items-center justify-center text-base font-bold text-white shadow-lg"
            style={{ backgroundColor: avatarColor }}
          >
            {user.fullName
              .split(' ')
              .map((n) => n[0])
              .join('')
              .slice(0, 2)
              .toUpperCase()}
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Your Profile
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Manage your personal details and account security
            </p>
          </div>
        </div>

        <Button variant="outline" size="sm" onClick={logout}>
          <LogOut className="h-4 w-4" />
          <span>Log Out</span>
        </Button>
      </div>

      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
          <User className="h-4 w-4 text-violet-500" />
          <span>Personal Information</span>
        </h2>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <Input
            label="Full Name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            minLength={2}
            required
          />
          <Input
            label="Email Address"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Avatar Accent Color
            </label>
            <div className="flex flex-wrap gap-2.5">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAvatarColor(c)}
                  className={`h-8 w-8 rounded-full transition-transform ${
                    avatarColor === c
                      ? 'ring-2 ring-offset-2 ring-violet-500 ring-offset-white dark:ring-offset-[#0d111a] scale-110'
                      : ''
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Avatar color ${c}`}
                />
              ))}
            </div>
          </div>

          <Button type="submit" loading={savingProfile}>
            Save Profile
          </Button>
        </form>
      </Card>

      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
          <Lock className="h-4 w-4 text-violet-500" />
          <span>{user.hasPassword ? 'Change Password' : 'Set Account Password'}</span>
        </h2>

        <form onSubmit={handleChangePassword} className="space-y-4">
          {user.hasPassword && (
            <Input
              label="Current Password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          )}
          <Input
            label="New Password"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={8}
            required
          />
          <Input
            label="Confirm New Password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            minLength={8}
            required
          />
          <Button type="submit" loading={savingPassword}>
            Update Password
          </Button>
        </form>
      </Card>
    </div>
  );
}
