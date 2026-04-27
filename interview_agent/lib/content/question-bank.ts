import type { RoleId } from '@/lib/content/roles';

export type QuestionType = 'tech' | 'project' | 'scenario' | 'behavior';

export type InterviewQuestion = {
  id: string;
  roleId: RoleId;
  type: QuestionType;
  difficulty: 1 | 2 | 3;
  title: string;
  question: string;
  keywords: string[];
  excellentAnswer: string;
  followUps: {
    triggerKeywords: string[];
    question: string;
  }[];
};

export const QUESTION_BANK: InterviewQuestion[] = [
  // Java Backend
  {
    id: 'jb-tech-jvm-gc',
    roleId: 'java_backend',
    type: 'tech',
    difficulty: 2,
    title: 'JVM & GC',
    question: '解释一下 JVM 的内存区域，以及一次 Minor GC / Full GC 常见触发条件。线上如何定位 GC 问题？',
    keywords: ['堆', '栈', '方法区', '元空间', '新生代', '老年代', 'STW', 'GC 日志', 'jstat', 'jmap'],
    excellentAnswer:
      '可按“内存区域→GC 类型→触发条件→排障手段”组织：线程私有（栈/本地方法栈/PC）与共享（堆/元空间）。Minor GC 多由新生代 Eden 满触发；Full GC 常见于老年代空间不足、元空间不足、显式 System.gc、晋升失败等。线上用 GC 日志（停顿/频率/回收量）、jstat 看代际使用与 GC 次数，必要时 jmap/jcmd dump 分析对象分布与引用链，结合业务流量/缓存策略定位根因（对象生命周期过长、分配过快、泄漏、参数不当）。',
    followUps: [
      { triggerKeywords: ['CMS', 'G1', 'ZGC'], question: '你提到的 GC 算法（如 G1）在停顿与吞吐间如何权衡？怎么选参数？' },
      { triggerKeywords: ['泄漏', 'dump'], question: '如果怀疑内存泄漏，你会如何从 dump 里验证？' },
    ],
  },
  {
    id: 'jb-project-deep-dw',
    roleId: 'java_backend',
    type: 'project',
    difficulty: 2,
    title: '项目深挖：高并发接口',
    question:
      '挑一个你做过的高并发接口/活动系统，讲清楚：核心链路、QPS/延迟指标、你做过的 3 个关键优化，以及如何验证效果。',
    keywords: ['QPS', 'P99', '限流', '降级', '缓存', '异步', '压测', '灰度', '监控'],
    excellentAnswer:
      '建议用 STAR+指标：S(峰值流量/目标P99)→T(稳定性目标)→A(缓存前置、热点隔离、异步化/队列削峰、读写分离、限流降级)→R(压测对比、线上监控、回滚预案)。强调可观测性：链路追踪、指标面板、日志采样；验证用 AB 对比/压测曲线，给出具体提升（P99 降低、错误率下降、缓存命中提升）。',
    followUps: [
      { triggerKeywords: ['缓存', 'redis'], question: '缓存一致性你怎么处理？遇到过穿透/击穿/雪崩吗？' },
      { triggerKeywords: ['限流', '降级'], question: '限流策略选择（令牌桶/漏桶/滑动窗口）以及降级兜底怎么设计？' },
    ],
  },
  {
    id: 'jb-scenario-transaction',
    roleId: 'java_backend',
    type: 'scenario',
    difficulty: 3,
    title: '场景题：分布式事务',
    question:
      '在“下单-扣库存-扣余额-发券”链路里，部分服务失败如何保证一致性？你会选 TCC、SAGA 还是消息最终一致？为什么？',
    keywords: ['幂等', '补偿', '消息', '事务消息', 'TCC', 'SAGA', '一致性', '可用性'],
    excellentAnswer:
      '先讲业务一致性等级与可用性要求，再选方案：强一致（TCC）成本高、侵入大；长事务/多步骤更适合 SAGA（正向+补偿），对外部系统可用消息最终一致（事务消息+本地事务+重试/死信+对账）。关键在幂等（业务唯一键）、重试边界、补偿可逆性、超时与对账。',
    followUps: [
      { triggerKeywords: ['幂等'], question: '幂等你怎么落地？唯一键怎么设计？重试如何避免重复扣减？' },
      { triggerKeywords: ['对账'], question: '最终一致下如何做对账与补偿？死信怎么处理？' },
    ],
  },
  {
    id: 'jb-behavior-conflict',
    roleId: 'java_backend',
    type: 'behavior',
    difficulty: 1,
    title: '行为题：冲突处理',
    question: '讲一次你和同事/产品在方案上有分歧的经历。你如何推动达成一致？结果如何？',
    keywords: ['沟通', '数据', '风险', '对齐', '复盘', '共识'],
    excellentAnswer:
      '结构化叙述：背景与分歧点→各自目标→你做的对齐动作（把问题量化、列选项与风险、拉齐边界/Owner）→决策依据→结果与复盘。体现“用数据+共识机制”而非情绪。',
    followUps: [{ triggerKeywords: ['风险', '复盘'], question: '这件事之后，你在流程/机制上做了什么改进，避免再次发生？' }],
  },

  // Web Frontend
  {
    id: 'wf-tech-react-render',
    roleId: 'web_frontend',
    type: 'tech',
    difficulty: 2,
    title: 'React 渲染与性能',
    question: '解释 React 的渲染流程与常见性能问题。你如何定位并优化一次卡顿？',
    keywords: ['render', 'reconciliation', 'memo', 'useMemo', 'useCallback', 'profiling', 'virtualization'],
    excellentAnswer:
      '先说明触发更新（state/props/context）→渲染→协调→提交。性能问题常见于不必要的重渲染、大列表、昂贵计算、频繁 setState。定位用 React DevTools Profiler、Performance 面板、打点；优化用 memoization、拆分组件、列表虚拟化、减少上下文粒度、避免 inline 对象/函数、批量更新。',
    followUps: [
      { triggerKeywords: ['context'], question: 'Context 导致全量重渲染如何避免？你会怎么拆分？' },
      { triggerKeywords: ['列表', '虚拟化'], question: '大列表虚拟化的原理与边界是什么？滚动白屏怎么处理？' },
    ],
  },
  {
    id: 'wf-project-deep',
    roleId: 'web_frontend',
    type: 'project',
    difficulty: 2,
    title: '项目深挖：性能与体验指标',
    question: '挑一个你负责的页面/模块，说清楚你做过哪些性能/体验优化，并给出量化指标（例如 LCP、CLS、TTI、转化率）。',
    keywords: ['LCP', 'CLS', 'TTI', 'bundle', 'code splitting', 'prefetch', 'cache', 'A/B'],
    excellentAnswer:
      '按“指标→瓶颈→策略→验证”讲：先建立基线（Web Vitals/埋点），定位瓶颈（包体/渲染/网络）。策略包括：路由级拆包、按需加载、图片优化（格式/尺寸/懒加载）、缓存策略、SSR/预渲染、骨架屏。验证用对比实验与监控看板，并描述业务指标提升。',
    followUps: [
      { triggerKeywords: ['拆包', 'bundle'], question: '你如何决定拆包粒度？怎么避免拆太碎导致请求过多？' },
      { triggerKeywords: ['缓存'], question: 'HTTP 缓存（ETag/Cache-Control）与 Service Worker 你怎么用？' },
    ],
  },
  {
    id: 'wf-scenario-auth',
    roleId: 'web_frontend',
    type: 'scenario',
    difficulty: 3,
    title: '场景题：登录态与安全',
    question: '前端如何设计登录态与权限控制？JWT 放哪里更合适？如何防 XSS/CSRF？',
    keywords: ['JWT', 'Cookie', 'HttpOnly', 'CSRF', 'XSS', 'CSP', 'SameSite'],
    excellentAnswer:
      '优先 HttpOnly Cookie + SameSite + CSRF token 降低 XSS 读取风险；若用 localStorage 需强化 XSS 防护（CSP、输入输出编码、依赖审计）。权限控制前后端都要做：路由守卫只是 UX，服务端必须鉴权授权。细节包括 token 刷新、失效处理、并发刷新、最小权限与审计。',
    followUps: [
      { triggerKeywords: ['刷新', 'refresh'], question: '刷新 token 的并发场景如何处理？怎么避免多次刷新导致覆盖？' },
      { triggerKeywords: ['权限'], question: '前端菜单与按钮级权限你怎么做？如何与后端权限模型对齐？' },
    ],
  },
  {
    id: 'wf-behavior-ownership',
    roleId: 'web_frontend',
    type: 'behavior',
    difficulty: 1,
    title: '行为题：Ownership',
    question: '讲一次你主动推动质量/工程化改进的经历（如 lint、测试、CI、组件库）。你如何说服团队？',
    keywords: ['工程化', '质量', 'CI', '测试', '规范', '推动'],
    excellentAnswer:
      '用“问题→影响→方案→落地→结果”讲：先量化问题（缺陷率、回滚次数、交付周期），再给低成本试点（在一个模块落地），最后推广形成规范与自动化，给出结果（缺陷下降、效率提升）。',
    followUps: [{ triggerKeywords: ['试点', '推广'], question: '如果团队抵触流程变更，你会如何分阶段推进？' }],
  },
];

export function getQuestionsForRole(roleId: RoleId) {
  const list = QUESTION_BANK.filter((q) => q.roleId === roleId);
  return list.length ? list : QUESTION_BANK.filter((q) => q.roleId === 'java_backend');
}

