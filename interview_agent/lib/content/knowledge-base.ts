import type { RoleId } from '@/lib/content/roles';

export type KnowledgeChunk = {
  id: string;
  roleId: RoleId;
  title: string;
  tags: string[];
  content: string;
};

export const KNOWLEDGE_BASE: KnowledgeChunk[] = [
  // Java backend
  {
    id: 'kb-jb-spring-transaction',
    roleId: 'java_backend',
    title: 'Spring 事务常见坑与最佳实践',
    tags: ['Spring', '事务', '传播', '隔离级别', '一致性'],
    content:
      '要点：1) 事务注解失效常见原因：同类方法自调用、非 public、代理模式不生效、异常被吞。2) 传播行为：REQUIRED/REQUIRES_NEW/NESTED 的区别与适用场景。3) 隔离级别与并发问题：脏读/不可重复读/幻读。4) 最佳实践：边界清晰、避免大事务、对外部系统用最终一致+补偿、幂等与重试策略。',
  },
  {
    id: 'kb-jb-redis-cache',
    roleId: 'java_backend',
    title: 'Redis 缓存三大问题与治理',
    tags: ['Redis', '缓存', '穿透', '击穿', '雪崩'],
    content:
      '穿透：请求不存在数据→缓存空值/布隆过滤器。击穿：热点 key 过期→互斥锁/逻辑过期/预热。雪崩：大量 key 同时过期或 Redis 故障→过期随机化、多级缓存、限流降级、熔断、隔离。务必配合监控（命中率、延迟、连接数）与降级兜底。',
  },
  {
    id: 'kb-jb-system-design',
    roleId: 'java_backend',
    title: '系统设计回答框架（面试可复用）',
    tags: ['系统设计', '高并发', '可用性', '可观测性'],
    content:
      '回答顺序建议：需求澄清→SLA/流量预估→数据模型→核心链路→读写扩展（缓存/分库分表/异步化）→稳定性（限流/降级/熔断/重试）→一致性→安全→可观测性→容量规划与演练。强调权衡与取舍。',
  },

  // Web frontend
  {
    id: 'kb-wf-web-vitals',
    roleId: 'web_frontend',
    title: 'Web Vitals 与常见优化手段',
    tags: ['性能', 'LCP', 'CLS', 'INP', 'TTFB'],
    content:
      'LCP：关键资源优先级（预加载、SSR/预渲染）、图片优化、减少阻塞 JS/CSS。CLS：预留尺寸、避免插入式广告/字体抖动。INP：减少长任务、拆分计算、虚拟化、减少不必要渲染。TTFB：缓存/边缘加速/接口优化。面试时要给“指标→手段→验证”。',
  },
  {
    id: 'kb-wf-security',
    roleId: 'web_frontend',
    title: '前端安全：XSS/CSRF/依赖安全',
    tags: ['安全', 'XSS', 'CSRF', 'CSP', 'SameSite'],
    content:
      'XSS：输入输出编码、CSP、避免 dangerouslySetInnerHTML、依赖审计。CSRF：SameSite Cookie、CSRF token、双重提交。依赖安全：锁版本、SCA 扫描、最小权限。JWT 存储：优先 HttpOnly Cookie，避免 localStorage 被 XSS 读到。',
  },
  {
    id: 'kb-wf-engineering',
    roleId: 'web_frontend',
    title: '工程化与质量：可落地的改进清单',
    tags: ['工程化', '质量', '测试', 'CI', '规范'],
    content:
      '建议从“低成本高收益”入手：ESLint/Prettier + 提交钩子、单元测试基线、关键链路 E2E、CI 质量门禁、错误监控（Sentry/日志）、组件库/设计系统、性能回归监控。给出分阶段推广策略。',
  },
];

export function getKbChunks(roleId: RoleId) {
  const list = KNOWLEDGE_BASE.filter((c) => c.roleId === roleId);
  return list.length ? list : KNOWLEDGE_BASE.filter((c) => c.roleId === 'java_backend');
}

