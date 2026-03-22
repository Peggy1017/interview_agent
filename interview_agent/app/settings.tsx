import { Redirect } from 'expo-router';

/** 设置已合并到「个人中心」，保留路由避免旧链接 404 */
export default function SettingsScreen() {
  return <Redirect href="/profile" />;
}
