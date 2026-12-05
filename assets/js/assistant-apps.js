/* Classroom Assistant app library: small forms that turn into a well-structured request.
   Each app: { id, cat, icon, zh, en, desc, fields, ask }
     fields: [{ k, zh, en, type: 'text'|'textarea'|'select', opts, ph, req, def }]
             def: 'grade' | 'subject' | 'lang' fills the value from "My class" (or a default)
     ask:    what the assistant should do (Chinese; the materials themselves follow the language field)
   compose(app, values) builds the message: 【应用：name】 + ask + the filled-in fields.
   Values typed into long text boxes (student writing, parent messages) are never remembered. */
(function () {
  'use strict';

  var CATS = [
    { id: 'plan', zh: '备课', en: 'Planning', icon: '📘' },
    { id: 'assess', zh: '出题练习', en: 'Practice & tests', icon: '📝' },
    { id: 'grade', zh: '批改评价', en: 'Feedback & grading', icon: '✍️' },
    { id: 'family', zh: '家校沟通', en: 'Families', icon: '✉️' },
    { id: 'manage', zh: '班级管理', en: 'Classroom management', icon: '🧭' },
    { id: 'activity', zh: '课堂互动', en: 'Activities & games', icon: '🎮' },
    { id: 'support', zh: '差异化与支持', en: 'Differentiation & support', icon: '🧗' },
    { id: 'me', zh: '老师自用', en: 'For teachers', icon: '☕' }
  ];

  var LANGS = ['English', '中文', '中英双语 · Bilingual', 'Español', 'Español + English'];
  var GRADES_PH = '例如：3rd grade / 五年级';

  // Field helpers
  function grade() { return { k: 'grade', zh: '年级', en: 'Grade', type: 'text', ph: GRADES_PH, def: 'grade' }; }
  function subject() { return { k: 'subject', zh: '科目', en: 'Subject', type: 'text', ph: '例如：Math / 科学', def: 'subject' }; }
  function topic(ph, req) { return { k: 'topic', zh: '主题', en: 'Topic', type: 'text', ph: ph || '例如：Fractions / 水循环', req: req !== false }; }
  function lang(label) { return { k: 'lang', zh: label || '材料语言', en: 'Language', type: 'select', opts: LANGS, def: 'lang' }; }
  function notes(ph) { return { k: 'notes', zh: '补充说明（选填）', en: 'Notes', type: 'textarea', rows: 2, ph: ph || '例如：班里有 3 位英语学习者；喜欢动手活动' }; }
  function count(opts, label) { return { k: 'count', zh: label || '数量', en: 'How many', type: 'select', opts: opts || ['5', '8', '10', '15', '20'] }; }
  function minutes(opts) { return { k: 'minutes', zh: '时长', en: 'Length', type: 'select', opts: opts || ['45 分钟', '30 分钟', '60 分钟', '90 分钟'] }; }
  function text(k, zh, en, ph, req, rows) { return { k: k, zh: zh, en: en, type: 'textarea', ph: ph, req: !!req, rows: rows || 4, secret: true }; }
  function line(k, zh, en, ph, req) { return { k: k, zh: zh, en: en, type: 'text', ph: ph, req: !!req }; }
  function pick(k, zh, en, opts) { return { k: k, zh: zh, en: en, type: 'select', opts: opts }; }

  var NO_NAMES = '（请不要写学生的真实姓名，可以用代号，如 A、小明→M）';

  var APPS = [
    /* ---------- 备课 Planning ---------- */
    { id: 'lesson-plan', cat: 'plan', icon: '📘', zh: '教案', en: 'Lesson plan', desc: '目标、导入、活动、差异化、检查理解，一步到位',
      fields: [grade(), subject(), topic(), minutes(), line('standards', '对齐的标准（选填）', 'Standards', '例如：CCSS 4.NF.A.1，留空则自动建议'), notes(), lang()],
      ask: '请用 create_document 做一份完整教案。结构：学习目标（用 "I can" 句式，并写出对齐的 Common Core / NGSS 等标准编号）、所需材料、导入（含老师要说的话）、新授（I do）、引导练习（We do）、独立练习（You do）、差异化（英语学习者 ELL / 需要支持的学生 / 学有余力的学生各一条）、检查理解的问题、总结与出口条、作业；最后附一张时间分配表。' },
    { id: 'unit-plan', cat: 'plan', icon: '🗂', zh: '单元计划', en: 'Unit plan', desc: '按周排好的单元规划和评估',
      fields: [grade(), subject(), topic('例如：Ecosystems / 分数单元'), pick('weeks', '周数', 'Weeks', ['1 周', '2 周', '3 周', '4 周', '6 周']), notes(), lang()],
      ask: '请用 create_document 做一份单元计划：单元目标与标准、核心问题 (Essential Questions)、关键词汇、前测思路、按周（再按课时）的教学安排表、形成性评价、总结性评价（项目或测试）、差异化建议、需要的材料。' },
    { id: 'hook', cat: 'plan', icon: '🎬', zh: '课堂导入', en: 'Lesson hook', desc: '5 种不同的开场方式，让学生一开始就投入',
      fields: [grade(), subject(), topic(), lang()],
      ask: '请给出 5 个不同类型的 3–5 分钟课堂导入（例如：引发好奇的问题、小故事、实物或演示、猜谜/小游戏、与生活的联系），每个写清楚怎么做，以及老师可以直接说的话。' },
    { id: 'objectives', cat: 'plan', icon: '🎯', zh: '学习目标与成功标准', en: 'Objectives & success criteria', desc: '"I can" 目标、标准编号、成功标准',
      fields: [grade(), subject(), topic(), lang()],
      ask: '请写出这节课的学习目标（"I can" 学生用语）、对齐的标准编号、3–4 条可观察的成功标准，以及一个能检查是否达成的小问题。' },
    { id: 'lesson-sequence', cat: 'plan', icon: '🧱', zh: '知识点拆解', en: 'Skill breakdown', desc: '把一个难的知识点拆成小步骤和常见错误',
      fields: [grade(), subject(), topic('例如：Long division / 两位数乘法'), lang()],
      ask: '请把这个知识点拆成学生能一步步学会的小步骤（先修知识 → 每一步 → 综合），每一步给一个示范例题；再列出学生最常见的 5 个错误、原因和纠正方法。' },
    { id: 'real-world', cat: 'plan', icon: '🌍', zh: '联系生活', en: 'Real-world connections', desc: '这个知识在生活和职业中用在哪里',
      fields: [grade(), subject(), topic(), lang()],
      ask: '请给出 6 个把这个知识点和学生生活、社会、职业联系起来的例子，每个配一个可以在课堂上问学生的问题。' },
    { id: 'pbl', cat: 'plan', icon: '🧩', zh: '项目式学习 (PBL)', en: 'Project-based learning', desc: '驱动问题、阶段任务、成果和评价',
      fields: [grade(), subject(), topic(), pick('weeks', '时长', 'Length', ['1 周', '2 周', '3 周', '4 周']), notes(), lang()],
      ask: '请用 create_document 设计一个项目式学习：驱动问题、真实情境与受众、学生最终成果、分阶段任务和时间表、小组分工建议、需要的材料、过程中的检查点；再用 create_rubric 给出最终成果的评分标准。' },
    { id: 'stem-lab', cat: 'plan', icon: '🔬', zh: '科学实验 / STEM 活动', en: 'Science lab / STEM', desc: '安全、材料简单的动手实验',
      fields: [grade(), topic('例如：Density / 植物需要阳光吗'), pick('mats', '材料', 'Materials', ['教室常见材料', '可以买少量材料', '只要纸笔']), lang()],
      ask: '请用 create_document 设计一个动手实验：探究问题、假设、材料清单（简单安全）、步骤、安全提醒、记录表（Markdown 表格）、结论问题和延伸。' },
    { id: 'sub-plan', cat: 'plan', icon: '🧳', zh: '代课教案', en: 'Substitute plan', desc: '请假时留给代课老师的一天安排',
      fields: [grade(), line('schedule', '今天的课程', 'Schedule', '例如：Reading, Math, Lunch, Science, PE', true), notes('例如：班级规矩、需要特别注意的学生（不要写名字）'), lang()],
      ask: '请用 create_document 写一份给代课老师的计划：欢迎语、作息和每节课的具体任务（材料放在哪里、学生要完成什么）、课堂常规和规矩、提前完成的学生做什么、紧急情况流程、留给我反馈的表格。' },

    /* ---------- 出题练习 Practice & tests ---------- */
    { id: 'worksheet', cat: 'assess', icon: '📝', zh: '练习纸', en: 'Worksheet', desc: '可打印，带答案',
      fields: [grade(), subject(), topic(), count(['5', '10', '15', '20']), pick('types', '题型', 'Question types', ['混合题型', '选择题', '简答题', '填空题', '判断题']), lang()],
      ask: '请用 create_worksheet 出一份练习纸，题目由易到难，附答案 (answer key)。简答题给适当的书写行数。' },
    { id: 'exit-ticket', cat: 'assess', icon: '🎟', zh: '出口条', en: 'Exit ticket', desc: '下课前 3 分钟检查学会了没有',
      fields: [grade(), subject(), topic(), lang()],
      ask: '请用 create_worksheet 做一张出口条：3 道题（1 道基础、1 道应用、1 道"我还有什么疑问"的反思题），附答案。' },
    { id: 'quiz-game', cat: 'assess', icon: '🎮', zh: '课堂问答游戏', en: 'Quiz game', desc: '投屏抢答，一题一题揭晓',
      fields: [grade(), subject(), topic(), count(['5', '8', '10', '15']), pick('level', '难度', 'Difficulty', ['基础复习', '中等', '有挑战']), lang()],
      ask: '请用 create_quiz 做一个课堂问答游戏，每题 4 个选项，附一句解释。' },
    { id: 'reading', cat: 'assess', icon: '📖', zh: '阅读理解', en: 'Reading comprehension', desc: '粘贴文章或给主题，自动出题',
      fields: [grade(), topic('文章主题（没有粘贴文章时使用）', false), text('passage', '文章（选填，粘贴原文）', 'Passage', '粘贴一段文章；留空则根据主题写一篇适合年级的短文', false, 6), count(['5', '8', '10']), lang()],
      ask: '请用 create_worksheet 做阅读理解：把文章（没有提供就先写一篇适合该年级的短文）放在说明里，题目包括事实细节、推理、词义、主旨和作者意图，附答案。' },
    { id: 'vocab', cat: 'assess', icon: '🔤', zh: '词汇卡', en: 'Vocabulary cards', desc: '释义、例句，可投屏翻卡',
      fields: [grade(), topic('主题（或在下面列出单词）', false), text('words', '单词表（选填）', 'Word list', '每行一个单词', false, 4), count(['8', '10', '12', '15', '20']), lang('释义语言')],
      ask: '请用 create_flashcards 做词汇卡：正面是单词，背面是适合该年级的简单释义（按所选语言），例句里用上这个单词。' },
    { id: 'vocab-practice', cat: 'assess', icon: '🧩', zh: '词汇练习', en: 'Vocabulary practice', desc: '选词填空、配对、造句',
      fields: [grade(), text('words', '单词表', 'Word list', '每行一个单词', true, 4), lang()],
      ask: '请用 create_worksheet 做词汇练习：配对（单词-释义）、选词填空、用单词造句三部分，附答案。' },
    { id: 'math-practice', cat: 'assess', icon: '➗', zh: '数学计算练习', en: 'Math practice', desc: '指定技能、难度，答案都算对',
      fields: [grade(), line('skill', '技能', 'Skill', '例如：两位数乘两位数 / adding fractions with unlike denominators', true), count(['10', '15', '20', '30']), pick('level', '难度', 'Difficulty', ['基础', '中等', '有挑战', '由易到难'])],
      ask: '请用 create_worksheet 出数学计算练习，最后两题是应用题。每道题的答案都要逐一验算，确保正确，附答案。' },
    { id: 'word-problems', cat: 'assess', icon: '🧮', zh: '数学应用题', en: 'Word problems', desc: '贴近生活的应用题，附解题步骤',
      fields: [grade(), line('skill', '技能', 'Skill', '例如：multi-step addition / 百分数', true), count(['5', '8', '10']), line('theme', '情境主题（选填）', 'Theme', '例如：体育、美食、太空'), lang()],
      ask: '请用 create_worksheet 出应用题，情境贴近学生生活，答案里写出解题步骤，并验算。' },
    { id: 'unit-test', cat: 'assess', icon: '🧪', zh: '单元测试', en: 'Unit test', desc: '多题型、分部分的正式测试',
      fields: [grade(), subject(), topic('单元名称'), count(['15', '20', '25', '30'], '题量'), notes('例如：重点考查……；不要考……'), lang()],
      ask: '请用 create_worksheet 出一份单元测试，分为选择题、简答题、综合题几个部分，覆盖不同难度（DOK 1–3），附答案和每部分建议分值。' },
    { id: 'review-guide', cat: 'assess', icon: '📚', zh: '复习提纲', en: 'Study guide', desc: '考前复习要点和自测题',
      fields: [grade(), subject(), topic('单元或考试范围'), lang()],
      ask: '请用 create_document 做一份学生用的复习提纲：关键概念（简明解释）、重点词汇、常见错误提醒、10 道自测题（答案放在最后）。' },
    { id: 'true-false', cat: 'assess', icon: '✅', zh: '判断对错快问快答', en: 'True or false', desc: '课堂快速检查，适合投屏',
      fields: [grade(), subject(), topic(), count(['8', '10', '15'])],
      ask: '请用 create_quiz 做一组判断题（选项只有 True / False），用来快速检查理解，每题附一句解释。' },

    /* ---------- 批改评价 Feedback & grading ---------- */
    { id: 'essay-feedback', cat: 'grade', icon: '✍️', zh: '作文批改', en: 'Writing feedback', desc: '优点、改进、逐句修改建议',
      fields: [grade(), line('task', '作文题目 / 要求', 'Assignment', '例如：Opinion essay: Should kids have homework?'), text('essay', '学生作文' + NO_NAMES, 'Student writing', '粘贴学生作文', true, 8), pick('focus', '重点', 'Focus', ['综合', '内容与观点', '结构与段落', '语言与用词', '语法与拼写']), pick('score', '打分', 'Score', ['不打分', '4 分制', '百分制', '按 6+1 写作特质']), lang('反馈语言')],
      ask: '请批改这篇作文：先写 2–3 条具体优点，再写 2–3 条下一步改进（都引用学生原句），然后用表格列出逐句修改（原句 → 修改 → 原因），最后给一段学生能看懂的鼓励话语。如果要求打分，按所选方式给分并说明理由。' },
    { id: 'rubric', cat: 'grade', icon: '📊', zh: '评分标准', en: 'Rubric', desc: '标准 × 等级的评分表',
      fields: [grade(), line('task', '作业或项目', 'Assignment', '例如：Science poster / 读后感', true), pick('levels', '等级数', 'Levels', ['4 级', '3 级', '5 级']), line('criteria', '想评价的方面（选填）', 'Criteria', '例如：内容、组织、用词、展示'), lang()],
      ask: '请用 create_rubric 做评分标准，描述要具体、可观察，学生也能看懂。' },
    { id: 'report-comments', cat: 'grade', icon: '💬', zh: '批量学生评语', en: 'Report card comments', desc: '一次写全班，每条一键复制',
      fields: [grade(), subject(), text('students', '学生情况（每行一位）' + NO_NAMES, 'Students', '例如：\nA：数学进步大，上课爱发言，书写需要加强\nB：安静认真，阅读量大，可以多参与小组讨论', true, 8), pick('tone', '语气', 'Tone', ['温暖鼓励', '正式', '简洁']), pick('length', '长度', 'Length', ['2–3 句', '4–5 句', '一段']), lang('评语语言')],
      ask: '请用 create_comments 为每位学生写评语：先肯定优点，再提一个具体的下一步目标，语气积极；每条用我给的代号作为 label，评语里用 "[Name]" 代替名字，方便我替换。' },
    { id: 'quick-feedback', cat: 'grade', icon: '🗒', zh: '作业快速反馈', en: 'Quick feedback', desc: '针对一份作业的简短反馈',
      fields: [grade(), line('task', '作业内容', 'Assignment', '例如：fraction worksheet'), text('work', '学生答案或你的观察' + NO_NAMES, 'Student work', '粘贴学生的答案，或写下你看到的问题', true, 5), lang('反馈语言')],
      ask: '请写一段给学生的简短反馈（"两颗星和一个愿望" Two stars and a wish 形式），并给我（老师）一句下一步教学建议。' },
    { id: 'praise-note', cat: 'grade', icon: '🌟', zh: '表扬信 / 进步报喜', en: 'Praise note home', desc: '发给家长的好消息',
      fields: [line('who', '学生代号' + NO_NAMES, 'Student', '例如：M'), line('what', '值得表扬的事', 'What happened', '例如：这周主动帮助新同学，数学测验进步 20 分', true), lang('语言')],
      ask: '请用 create_document 写一封简短温暖的表扬信（给家长），具体说明孩子做得好的地方，用 [Name] 代替名字；再给一个 3 句话的短信版本。' },
    { id: 'self-assess', cat: 'grade', icon: '🔍', zh: '学生自评表', en: 'Student self-assessment', desc: '学生给自己打分和反思',
      fields: [grade(), line('task', '项目或单元', 'Project / unit', '例如：Book report'), lang()],
      ask: '请用 create_worksheet 做一份学生自评表：4–6 条"我能……"陈述（让学生勾选 1–4），再加 3 道反思题（我最自豪的、我遇到的困难、下次我会）。' },
    { id: 'peer-review', cat: 'grade', icon: '🤝', zh: '同伴互评单', en: 'Peer review form', desc: '让学生互相给建设性意见',
      fields: [grade(), line('task', '作品类型', 'Work', '例如：narrative writing / 海报'), lang()],
      ask: '请用 create_worksheet 做一份同伴互评单：检查清单、"我喜欢……/ 我想知道……/ 我建议……"句式填空，并给出礼貌反馈的句子开头示例。' },

    /* ---------- 家校沟通 Families ---------- */
    { id: 'parent-email', cat: 'family', icon: '✉️', zh: '家长邮件', en: 'Email to families', desc: '通知、进步、关心，一封写好',
      fields: [pick('purpose', '目的', 'Purpose', ['活动通知', '学生进步', '行为问题', '学业担忧', '感谢', '其他']), text('details', '具体内容', 'Details', '例如：下周五去科学馆，需要签同意书，带午餐', true, 4), pick('tone', '语气', 'Tone', ['友好', '正式', '简短']), lang('邮件语言')],
      ask: '请写好这封邮件（包括主题行）。按我的规则：先给邮件成品；如果我用中文提问，再用中文简单解释要点。行为或学业问题要先说优点、描述事实、提出合作方案。' },
    { id: 'newsletter', cat: 'family', icon: '📰', zh: '班级简报', en: 'Class newsletter', desc: '本周学了什么、接下来做什么',
      fields: [grade(), text('week', '本周学习内容', 'This week', '例如：Math: fractions; Reading: character traits', true, 4), text('events', '活动和提醒（选填）', 'Events & reminders', '例如：周三照相日，周五提前放学', false, 3), lang('语言')],
      ask: '请用 create_document 写一份给家长的班级简报：本周学习、在家可以怎么帮孩子（每科一条小建议）、重要日期、提醒事项。语气友好，段落简短。' },
    { id: 'tough-reply', cat: 'family', icon: '💗', zh: '高情商回复家长', en: 'Reply to a difficult message', desc: '冷静、专业、有同理心',
      fields: [text('message', '家长发来的内容' + NO_NAMES, 'Parent message', '粘贴家长的消息', true, 5), text('facts', '你掌握的情况和立场', 'Your side', '例如：作业确实有要求，孩子交了两次都没有完成', false, 3), lang('回复语言')],
      ask: '请帮我写回复：先表达理解，再陈述事实，最后提出具体的下一步和沟通方式，不卑不亢；另外给我 3 条和这位家长沟通的小建议。' },
    { id: 'conference', cat: 'family', icon: '👪', zh: '家长会谈话要点', en: 'Conference notes', desc: '优点、关注点、目标和问题',
      fields: [line('who', '学生代号' + NO_NAMES, 'Student', '例如：A'), text('strengths', '优点', 'Strengths', '', true, 2), text('concerns', '需要关注的地方', 'Concerns', '', false, 2), lang()],
      ask: '请用 create_document 准备家长会谈话要点：开场、优点（具体例子）、关注点（用"我们一起"的说法）、可以在家做的 2–3 件事、想问家长的问题、下一步计划和跟进时间。' },
    { id: 'translate', cat: 'family', icon: '🌐', zh: '翻译给家长', en: 'Translate for families', desc: '准确、自然，保留语气',
      fields: [text('message', '要翻译的内容', 'Message', '粘贴通知或消息', true, 5), pick('to', '翻译成', 'Translate to', ['English', '中文', 'Español', 'Tiếng Việt', 'العربية', 'Français', 'Português', '한국어'])],
      ask: '请把内容翻译成目标语言，自然、礼貌，适合家长阅读，日期和时间格式要符合目标语言习惯；最后用中文列出翻译时需要我确认的地方（如有）。' },
    { id: 'welcome-letter', cat: 'family', icon: '👋', zh: '开学欢迎信', en: 'Welcome letter', desc: '介绍自己、班级规矩和联系方式',
      fields: [grade(), subject(), text('about', '关于你（选填）', 'About you', '例如：教书 5 年，喜欢户外，有一只狗', false, 3), lang('语言')],
      ask: '请用 create_document 写一封开学欢迎信（给家长和学生）：自我介绍、这一年会学什么、课堂期望、需要准备的物品、沟通方式（留 [Email] 等占位），语气热情。' },
    { id: 'reminder', cat: 'family', icon: '⏰', zh: '提醒短信', en: 'Quick reminder', desc: '一两句话的提醒，可直接群发',
      fields: [line('what', '提醒什么', 'What', '例如：明天交阅读记录，带运动鞋', true), lang('语言')],
      ask: '请写 3 个不同版本的简短提醒（每个不超过 2 句），可以直接发到家长群或短信。' },

    /* ---------- 班级管理 Classroom management ---------- */
    { id: 'class-rules', cat: 'manage', icon: '📜', zh: '班级公约', en: 'Class agreements', desc: '正面表述的公约 + 对应加分项',
      fields: [grade(), line('values', '你重视的品质（选填）', 'Values', '例如：尊重、负责、安全'), lang()],
      ask: '请用 create_document 写 5 条正面表述的班级公约（每条配一句给学生的解释和一个具体例子）；再用 add_class_point_buttons 给出 5–6 个和公约对应的加分项。' },
    { id: 'point-buttons', cat: 'manage', icon: '⭐', zh: '设计加分项', en: 'Point buttons', desc: '一键加到"班级积分"',
      fields: [grade(), line('focus', '想鼓励的行为', 'Focus', '例如：按时交作业、主动发言、整理桌面', true)],
      ask: '请用 add_class_point_buttons 设计 6–8 个加分项（以正向为主，最多 2 个扣分项），每个配一个合适的 emoji，标签简短。' },
    { id: 'board-post', cat: 'manage', icon: '🖥', zh: '今日作业和通知上大屏', en: 'Post to class board', desc: '整理成简短条目，一键放到班务大屏',
      fields: [text('homework', '今天的作业', 'Homework', '随便写，例如：数学 p12 1-10，读书 20 分钟', false, 3), text('notice', '通知（选填）', 'Notice', '例如：明天带水彩笔，周五运动会', false, 2), lang('语言')],
      ask: '请把作业和通知整理成简短清楚、学生一眼能看懂的条目（每行一项），然后用 post_to_class_board 放到班务大屏。' },
    { id: 'routine-script', cat: 'manage', icon: '🗣', zh: '课堂常规讲话稿', en: 'Routine script', desc: '教排队、过渡、交作业等常规',
      fields: [grade(), line('routine', '要教的常规', 'Routine', '例如：排队、小组讨论音量、交作业、上厕所', true), lang()],
      ask: '请用 create_document 写一份教这个课堂常规的讲话稿：为什么重要、具体步骤（3–5 步，学生能记住）、老师示范（I do）、全班练习（We do）、学生展示（You do）、做对时的表扬话语、需要重来时怎么说。' },
    { id: 'behavior-plan', cat: 'manage', icon: '🧭', zh: '行为支持计划', en: 'Behavior support plan', desc: '分析原因、替代行为、强化策略',
      fields: [grade(), text('behavior', '行为描述' + NO_NAMES, 'Behavior', '例如：数学课上经常离开座位、打断别人', true, 3), text('context', '常发生的时间 / 已尝试的方法（选填）', 'Context', '', false, 3)],
      ask: '请用 create_document 写一份行为支持计划：用 ABC（前因-行为-后果）分析可能的功能、目标替代行为、预防策略、教学策略、强化方式、出现问题行为时的应对、数据记录表（Markdown 表格）、与家长沟通的要点。语气专业、尊重学生。' },
    { id: 'morning-meeting', cat: 'manage', icon: '🌅', zh: '晨会 / 班会', en: 'Morning meeting', desc: '问候、分享、活动、寄语',
      fields: [grade(), topic('主题（选填）', false), minutes(['15 分钟', '20 分钟', '30 分钟', '40 分钟'])],
      ask: '请用 create_document 设计一次晨会/班会：问候方式、分享话题、小组活动、晨间寄语（写在黑板上的话），每部分写清时间和老师要说的话。' },
    { id: 'sel', cat: 'manage', icon: '💛', zh: '社会情感学习 (SEL)', en: 'SEL lesson', desc: '情绪、友谊、解决冲突',
      fields: [grade(), pick('skill', '能力', 'Skill', ['认识情绪', '自我调节', '同理心', '交朋友', '解决冲突', '成长型思维', '应对压力']), minutes(['15 分钟', '30 分钟', '45 分钟'])],
      ask: '请用 create_document 设计一节社会情感学习课：目标、讨论导入、互动活动、情境卡片（4–6 个情境）、反思问题、可以贴在教室里的小提示。' },
    { id: 'reflection-sheet', cat: 'manage', icon: '🔁', zh: '行为反思单', en: 'Think sheet', desc: '学生犯错后的反思和修复',
      fields: [grade(), lang()],
      ask: '请用 create_worksheet 做一份行为反思单：发生了什么、我当时的感受、对别人造成的影响、下次我可以怎么做、我想怎样弥补；语气不责备、适合该年级。' },
    { id: 'seating', cat: 'manage', icon: '🪑', zh: '座位和分组建议', en: 'Seating & grouping tips', desc: '按需要安排座位与小组',
      fields: [grade(), pick('goal', '目标', 'Goal', ['减少讲话', '互相帮助', '小组合作', '照顾特殊需要']), line('size', '班级人数', 'Class size', '例如：24')],
      ask: '请给出座位安排和分组的建议：推荐的桌椅布局（说明原因）、分组原则、需要特别安排的学生类型（不要用名字）、怎样定期调换。可以提醒我用 ClassKit 的随机分组工具。' },

    /* ---------- 课堂互动 Activities & games ---------- */
    { id: 'activity-ideas', cat: 'activity', icon: '💡', zh: '课堂活动点子', en: 'Activity ideas', desc: '10 分钟以内、材料简单',
      fields: [grade(), subject(), topic(), pick('mode', '形式', 'Format', ['不限', '小组合作', '全班', '动起来', '安静个人'])],
      ask: '请给 6 个关于这个主题的课堂互动活动，每个 10 分钟以内、材料简单，写清步骤和要说的话。' },
    { id: 'brain-break', cat: 'activity', icon: '🤸', zh: '课间小游戏', en: 'Brain breaks', desc: '1–5 分钟，让学生动一动',
      fields: [grade(), pick('space', '场地', 'Space', ['在座位上', '可以站起来', '可以走动'])],
      ask: '请给 8 个 1–5 分钟的课间小游戏 (brain breaks)，不需要材料，写清规则和老师口令。' },
    { id: 'discussion', cat: 'activity', icon: '🗨', zh: '讨论问题', en: 'Discussion questions', desc: '由浅入深，附句子开头',
      fields: [grade(), topic('主题或文章'), text('text', '文章（选填）', 'Text', '粘贴文章，问题会更贴切', false, 4), lang()],
      ask: '请出 10 个讨论问题，按 DOK 1–4 由浅入深排列；再给学生 6 个讨论用的句子开头 (sentence starters)。' },
    { id: 'role-play', cat: 'activity', icon: '🎭', zh: '历史人物采访', en: 'Interview a historical figure', desc: '让 AI 扮演人物，学生提问',
      fields: [grade(), line('figure', '人物或角色', 'Figure', '例如：Benjamin Franklin / 李白 / 一滴水', true), lang('对话语言')],
      ask: '请先写一段 3 句话的人物开场白，然后进入角色扮演：之后学生的提问由你以该人物的身份回答（适合该年级、内容准确、不超过 5 句）。最后给我 8 个学生可以问的问题作为参考。' },
    { id: 'story', cat: 'activity', icon: '📚', zh: '词汇小故事', en: 'Story with vocabulary', desc: '把生词编进一个有趣的故事',
      fields: [grade(), text('words', '要用到的单词', 'Words', '每行一个', true, 4), line('theme', '故事主题（选填）', 'Theme', '例如：太空冒险'), lang()],
      ask: '请写一个有趣的短故事，把所有单词都用上并加粗，适合该年级；故事后附 3 个理解问题。' },
    { id: 'debate', cat: 'activity', icon: '⚖️', zh: '辩论 / 观点表达', en: 'Debate', desc: '辩题、正反方论点、流程',
      fields: [grade(), topic('辩题或话题')],
      ask: '请用 create_document 准备一场适合该年级的课堂辩论：辩题、正反方各 3 个论点和证据提示、流程和时间、观众记录表、评分要点。' },
    { id: 'riddles', cat: 'activity', icon: '🧠', zh: '谜语和脑筋急转弯', en: 'Riddles & puzzles', desc: '和学科相关，适合投屏',
      fields: [grade(), subject(), count(['5', '8', '10'])],
      ask: '请用 create_quiz 出和这个学科相关的谜语或脑筋急转弯（4 个选项），每题附解释。' },
    { id: 'gallery-walk', cat: 'activity', icon: '🖼', zh: '画廊漫步 / 站点活动', en: 'Stations / gallery walk', desc: '多个站点轮换学习',
      fields: [grade(), subject(), topic(), pick('n', '站点数', 'Stations', ['4', '5', '6'])],
      ask: '请用 create_document 设计一个站点轮换活动：每个站点的任务卡（可以打印剪开）、需要的材料、时间安排、学生记录单。' },

    /* ---------- 差异化与支持 Differentiation & support ---------- */
    { id: 'leveled-text', cat: 'support', icon: '📶', zh: '分层改写', en: 'Leveled text', desc: '同一篇文章改成三个难度',
      fields: [text('text', '原文', 'Text', '粘贴文章', true, 6), line('levels', '目标年级（选填）', 'Levels', '例如：2nd / 4th / 6th grade'), lang()],
      ask: '请把文章改写成三个难度（较易 / 年级水平 / 较难），保留关键信息，并标出每个版本的大致阅读等级 (Lexile 或年级)。' },
    { id: 'differentiate', cat: 'support', icon: '🎚', zh: '分层任务', en: 'Differentiated tasks', desc: '同一目标，三种难度的任务',
      fields: [grade(), subject(), topic(), text('task', '原来的任务（选填）', 'Original task', '', false, 3), lang()],
      ask: '请为同一个学习目标设计三个层次的任务（需要支持 / 年级水平 / 拓展挑战），写清每层的支架、要求和完成标准。' },
    { id: 'ell-support', cat: 'support', icon: '🗺', zh: '英语学习者支持 (ELL)', en: 'ELL supports', desc: '词汇、句型框架、图示',
      fields: [grade(), subject(), topic(), pick('level', '英语水平 (WIDA)', 'WIDA level', ['1 Entering', '2 Emerging', '3 Developing', '4 Expanding']), pick('home', '母语（选填）', 'Home language', ['不指定', '中文', 'Español', 'Tiếng Việt', 'العربية'])],
      ask: '请为这节课准备英语学习者支持：关键词汇（简单释义，如选择了母语则附翻译）、句型框架 (sentence frames)、图示或手势建议、和同伴合作的方法、调整后的任务与评价方式。' },
    { id: 'accommodations', cat: 'support', icon: '🧩', zh: '调整与便利措施', en: 'Accommodations', desc: '针对学习需要的课堂调整',
      fields: [grade(), pick('need', '学习需要', 'Need', ['注意力 (ADHD)', '阅读困难', '书写困难', '数学困难', '自闭症谱系', '焦虑', '学有余力']), line('task', '课堂任务（选填）', 'Task', '例如：写一篇说明文')],
      ask: '请给出针对这种学习需要的课堂调整和便利措施：环境、教学、作业、评价四方面，每条具体可操作；注明这些是一般建议，具体以学生的 IEP / 504 计划为准。' },
    { id: 'scaffold', cat: 'support', icon: '🏗', zh: '学习支架', en: 'Scaffolds', desc: '图形组织器、步骤卡、例题',
      fields: [grade(), line('task', '学生要完成的任务', 'Task', '例如：写一段观点段落 / 解两步方程', true), lang()],
      ask: '请为这个任务设计学习支架：步骤清单、图形组织器（用 Markdown 表格）、示范例子、句子开头，并说明怎样逐步撤掉支架。' },
    { id: 'challenge', cat: 'support', icon: '🚀', zh: '拓展挑战', en: 'Extension challenges', desc: '给提前完成、学有余力的学生',
      fields: [grade(), subject(), topic()],
      ask: '请给 6 个拓展挑战任务（开放性、需要高阶思维），学生可以独立完成，每个写清要求和成果形式。' },

    /* ---------- 老师自用 For teachers ---------- */
    { id: 'explain', cat: 'me', icon: '🧒', zh: '讲给学生听', en: 'Explain simply', desc: '用学生听得懂的话解释概念',
      fields: [grade(), line('concept', '概念', 'Concept', '例如：photosynthesis / 分数的意义', true), lang()],
      ask: '请用适合该年级学生的语言解释这个概念：一个类比、一个生活例子、一个常见误解的澄清、一个检查理解的小问题。' },
    { id: 'staff-email', cat: 'me', icon: '📧', zh: '给同事 / 校长的邮件', en: 'Email to staff', desc: '请求、汇报、协调',
      fields: [line('to', '收件人', 'To', '例如：principal / 年级组同事'), text('details', '要说的事', 'Details', '', true, 4), pick('tone', '语气', 'Tone', ['专业', '友好', '简短'])],
      ask: '请写好这封邮件（含主题行），清楚说明目的、背景和希望对方做什么。' },
    { id: 'reflection', cat: 'me', icon: '💭', zh: '教学反思', en: 'Teaching reflection', desc: '复盘一节课，找到下一步',
      fields: [text('what', '这节课的情况', 'What happened', '例如：小组活动太吵，一半学生没完成', true, 5)],
      ask: '请帮我做教学反思：哪些做得好、问题可能的原因、下节课可以尝试的 3 个具体调整、怎样知道调整有效。' },
    { id: 'observation', cat: 'me', icon: '👀', zh: '观察记录整理', en: 'Observation notes', desc: '把零散笔记整理成规范记录',
      fields: [text('notes', '你的笔记' + NO_NAMES, 'Notes', '例如：M 数学课主动讲解给同桌，10:20 离座两次', true, 5), pick('kind', '用途', 'Use', ['学生观察记录', '听课记录', '行为数据记录'])],
      ask: '请把笔记整理成客观、规范的记录（事实描述，不加主观评价），并给出总结和可以采取的下一步。' },
    { id: 'pd-goal', cat: 'me', icon: '🌱', zh: '专业发展目标', en: 'Professional goal', desc: 'SMART 目标和行动计划',
      fields: [line('area', '想提升的方面', 'Area', '例如：课堂管理、提问技巧、数据驱动教学', true)],
      ask: '请帮我写一个 SMART 专业发展目标，并给出行动步骤、需要的资源、衡量进展的方法和时间表。' },
    { id: 'grant', cat: 'me', icon: '💰', zh: '募捐 / 申请经费', en: 'Grant / DonorsChoose', desc: '为班级项目申请资源',
      fields: [grade(), line('need', '需要什么', 'What you need', '例如：flexible seating, 20 本图画书', true), text('why', '对学生的帮助', 'Why', '', false, 3)],
      ask: '请写一份为班级申请资源的文案（适合 DonorsChoose 或学校小额经费）：标题、我的学生、我的项目、它会带来的改变，语气真诚具体。' },
    { id: 'summarize', cat: 'me', icon: '📄', zh: '文章总结', en: 'Summarize a text', desc: '读文件、会议纪要、长邮件',
      fields: [text('text', '粘贴内容', 'Text', '', true, 8), pick('format', '格式', 'Format', ['要点列表', '一段话', '要点 + 需要我做的事'])],
      ask: '请总结这段内容，突出关键信息、截止日期和需要我采取的行动。' }
  ];

  /** The message sent to the assistant. Empty optional fields are left out. */
  function compose(app, values) {
    var lines = ['【应用：' + app.zh + ' · ' + app.en + '】', app.ask, '', '信息：'];
    app.fields.forEach(function (f) {
      var v = String(values[f.k] == null ? '' : values[f.k]).trim();
      if (!v) return;
      if (f.type === 'textarea' && v.indexOf('\n') !== -1) lines.push('- ' + f.zh.replace(/（.*?）/g, '') + '：\n' + v);
      else lines.push('- ' + f.zh.replace(/（.*?）/g, '') + '：' + v);
    });
    return lines.join('\n');
  }

  window.CKApps = { CATS: CATS, APPS: APPS, compose: compose };
})();
