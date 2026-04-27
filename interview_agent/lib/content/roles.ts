export type RoleId = string;

export type InterviewRole = {
  id: RoleId;
  name: string;
  subtitle: string;
  coreStacks: string[];
  evaluationFocus: string[];
};

export const ROLES: InterviewRole[] = [
  {
    id: 'java_backend',
    name: 'Java 后端工程师',
    subtitle: '高并发 / 微服务\n数据库 / 中间件',
    coreStacks: ['Java', 'Spring Boot', 'MySQL', 'Redis', 'MQ', 'JVM', 'Linux', '微服务', '系统设计'],
    evaluationFocus: ['技术正确性', '系统设计与权衡', '性能与稳定性意识', '排障思路', '项目深挖与指标'],
  },
  {
    id: 'web_frontend',
    name: 'Web 前端工程师',
    subtitle: '工程化 / 性能 / 组件化\n交互与可访问性',
    coreStacks: ['TypeScript', 'React', '状态管理', '工程化', '性能优化', '网络与安全', '可访问性', '测试'],
    evaluationFocus: ['技术深度与边界', '工程化与质量', '性能与体验', '沟通与协作', '项目复盘与数据'],
  },
  {
    id: 'python_algorithm',
    name: 'Python 算法工程师',
    subtitle: '算法 / 数据结构\n复杂度与边界',
    coreStacks: ['Python', '数据结构', '算法', '复杂度分析', '常见题型', '代码鲁棒性'],
    evaluationFocus: ['思路清晰', '复杂度与边界', '实现正确性', '举例与反证', '沟通表达'],
  },
];

export function getRole(roleId: RoleId): InterviewRole {
  const r = ROLES.find((x) => x.id === roleId);
  if (r) return r;
  return {
    id: roleId,
    name: String(roleId),
    subtitle: '自定义岗位',
    coreStacks: [],
    evaluationFocus: [],
  };
}

/** 个人中心「目标岗位」优先，其余按 ROLES 原顺序排在后面（首页/岗位页与之一致） */
export function sortRolesByPreference(preferredId: RoleId): InterviewRole[] {
  const first = ROLES.find((r) => r.id === preferredId);
  if (!first) return [...ROLES];
  return [first, ...ROLES.filter((r) => r.id !== preferredId)];
}

