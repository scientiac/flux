import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { useAppContext } from '../context/AppContext';
import { findSftpAccountByHost, loadSftpAccounts } from '../src/sftp/store';

/** Handles flux://edit?host=<host>&path=<remotePath> deep links for SFTP/pubnix files. */
export default function EditDeepLink() {
  const { host, path } = useLocalSearchParams<{ host?: string; path?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { showToast } = useAppContext();

  useEffect(() => {
    let active = true;
    (async () => {
      await loadSftpAccounts();
      if (!active) return;
      const targetHost = typeof host === 'string' ? host.trim() : '';
      const targetPath = typeof path === 'string' ? path.trim() : '';
      if (!targetHost || !targetPath) {
        showToast('Invalid edit link: host and path are required.', 'error');
        router.replace('/');
        return;
      }
      const account = findSftpAccountByHost(targetHost);
      if (!account) {
        showToast(`No SFTP server configured for ${targetHost}.`, 'error');
        router.replace('/sftp-setup');
        return;
      }
      router.replace(`/editor/${encodeURIComponent(targetPath)}?sftp=${encodeURIComponent(account.id)}`);
    })();
    return () => {
      active = false;
    };
  }, [host, path, router, showToast]);

  return <View style={{ flex: 1, backgroundColor: theme.colors.background }} />;
}
