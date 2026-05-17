const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { marked } = require('marked');
marked.setOptions({ mangle: false, headerIds: false });

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const BLOG_PREFIX = 'blog-';

let postsCache = null;
let dbPostsCache = null;

// Lazy-load database to avoid crash if DB is unavailable
function getSql() {
  try {
    return require('../lib/database').sql;
  } catch {
    return null;
  }
}

function parseMetaLine(line) {
  const match = line.match(/^\*\*([^*]+):\*\*\s*(.+)/);
  return match ? { key: match[1].trim(), value: match[2].trim() } : null;
}

function sanitizeContent(text) {
  if (!text) return '';
  return text
    .replace(/\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430/g, 'bloqueio')
    .replace(/\u043C\u043D\u043E\u0436\u0435\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u043C\u0438 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430\u043C\u0438/g, 'múltiplas contas')
    .replace(/\u0441\u0432\u044F\u0437\u044C/g, 'vínculo')
    .replace(/\u043E\u0431\u043D\u0430\u0440\u0443\u0436\u0435\u043D/g, 'detectado')
    .replace(/\u0430\u043A\u043A\u0430\u0443\u043D\u0442\u043E\u0432/g, 'contas')
    .replace(/\u043F\u043E\u0434\u043E\u0437\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u0443\u044E/g, 'suspeita')
    .replace(/being /g, '')
    .replace(/consistency/g, 'consistência')
    .replace(/[\u4E00-\u9FFF]+/g, '')
    .replace(/[ \t]+/g, ' ').trim()
    .replace(/\n{3,}/g, '\n\n');
}

function slugify(text) {
  return text
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const CATEGORY_MAP = {
  'guides': 'tutorial',
  'marketing': 'marketing',
  'marketing digital': 'marketing',
  'anúncios': 'marketing',
  'advertising': 'marketing',
  'security': 'segurança',
  'technology': 'dicas',
  'automation': 'automação',
  'automações': 'automação',
  'automations': 'automação',
  'social media': 'marketing',
  'e-commerce': 'casos de uso',
  'business': 'dicas',
  'gaming': 'casos de uso',
  'entertainment': 'dicas',
  'finance': 'dicas',
  'crypto': 'novidades',
  'ai': 'novidades',
  'privacy': 'segurança',
  'development': 'tutorial',
  'education': 'tutorial',
  'health': 'dicas',
  'lifestyle': 'dicas',
  'career': 'dicas',
  'sales': 'marketing',
  'seo': 'marketing',
  'local business': 'casos de uso',
  'real estate': 'casos de uso',
  'travel': 'casos de uso',
  'content creation': 'marketing',
  'copywriting': 'marketing',
  'data science': 'dicas',
  'events': 'casos de uso',
  'loyalty': 'dicas',
  'podcast': 'dicas',
  'sports': 'casos de uso',
  'trading': 'dicas',
  'web3': 'novidades',
  'agriculture': 'casos de uso',
  'agrotech': 'casos de uso',
  'b2b': 'marketing',
  'blockchain': 'novidades',
  'consumer tips': 'dicas',
  'crm': 'marketing',
  'international trade': 'casos de uso',
  'investment': 'dicas',
  'iot': 'novidades',
  'learning': 'tutorial',
  'machine learning': 'novidades',
  'networking': 'dicas',
  'programming': 'tutorial',
  'remote work': 'dicas',
  'rewards': 'dicas',
  'smart home': 'novidades',
  'wellness': 'dicas',
  'youtube': 'marketing',
  'betting': 'casos de uso',
  'crypto': 'novidades',
  'nft': 'novidades',
  'tiktok shop': 'casos de uso',
  'whatsapp': 'casos de uso',
  'telegram': 'casos de uso',
  'dating': 'casos de uso',
  'freelancers': 'dicas',
  'dropshipping': 'casos de uso',
  'concursos': 'casos de uso',
  'comparadores': 'casos de uso',
  'copywriting': 'marketing',
  'criadores': 'marketing',
  'devs': 'tutorial',
  'ead': 'tutorial',
  'fantasy sports': 'casos de uso',
  'imobiliário': 'casos de uso',
  'imobiliario': 'casos de uso',
  'iot': 'novidades',
  'privacidade': 'segurança',
  'review': 'dicas',
  'saúde mental': 'dicas',
  'saude mental': 'dicas',
  'seguros': 'dicas',
  'seo local': 'casos de uso',
  'streaming': 'casos de uso',
  'viagens': 'casos de uso',
  'vpn': 'segurança',
  'robo investimentos': 'dicas',
  'robô investimentos': 'dicas',
  'podcast': 'dicas',
  'afiliados': 'marketing',
  'anúncios': 'marketing',
};

function mapCategory(cat) {
  return CATEGORY_MAP[cat.toLowerCase().trim()] || 'dicas';
}

function loadFilePosts() {
  const posts = [];
  const files = fs.readdirSync(PUBLIC_DIR).filter(f => f.startsWith(BLOG_PREFIX) && f.endsWith('.html'));

  for (const file of files) {
    try {
      const filePath = path.join(PUBLIC_DIR, file);
      const raw = fs.readFileSync(filePath, 'utf-8');
      const lines = raw.split('\n');
      const stats = fs.statSync(filePath);

      let title = '';
      let metaTitle = '';
      let metaDescription = '';
      let contentLines = [];
      let tags = '';
      let categories = '';
      let slug = '';
      let inContent = false;
      let pastFirstSep = false;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (line.startsWith('# ') && !title) {
          title = line.substring(2).trim();
          continue;
        }

        const meta = parseMetaLine(line);
        if (meta) {
          if (meta.key.toLowerCase().startsWith('meta title')) {
            metaTitle = meta.value;
          } else if (meta.key.toLowerCase().startsWith('meta description')) {
            metaDescription = meta.value;
          } else if (meta.key.toLowerCase() === 'tags') {
            tags = meta.value;
          } else if (meta.key.toLowerCase() === 'categorias') {
            categories = meta.value;
          } else if (meta.key.toLowerCase() === 'slug') {
            slug = meta.value;
          }
          continue;
        }

        if (line.startsWith('---')) {
          if (!pastFirstSep) {
            pastFirstSep = true;
          }
          continue;
        }

        if (pastFirstSep && !inContent) {
          inContent = true;
        }

        if (inContent && !meta) {
          contentLines.push(line);
        }
      }

      if (!slug) {
        slug = file.replace(BLOG_PREFIX, '').replace('.html', '');
      }

      const rawContent = contentLines.join('\n').trim();
      const cleanedContent = sanitizeContent(rawContent);
      const excerpt = metaDescription || (cleanedContent.length > 200 ? cleanedContent.substring(0, 200).replace(/[#*\[\]]/g, '').trim() + '...' : cleanedContent.replace(/[#*\[\]]/g, '').trim());

      const htmlContent = marked.parse(cleanedContent);

      const categoryList = categories ? categories.split(',').map(c => c.trim().toLowerCase()) : ['dicas'];
      const primaryCategory = mapCategory(categoryList[0]);
      const tagList = tags ? tags.split(',').map(t => t.trim()) : [];

      posts.push({
        id: posts.length + 1,
        slug: slug,
        title: title,
        meta_title: metaTitle || title,
        meta_description: metaDescription || excerpt,
        excerpt: excerpt,
        content: htmlContent,
        category: primaryCategory,
        categories: categoryList,
        tags: tagList,
        image_url: null,
        status: 'published',
        created_at: stats.birthtime || stats.mtime,
        updated_at: stats.mtime,
        reading_time: Math.max(1, Math.ceil(htmlContent.replace(/<[^>]+>/g, '').split(' ').length / 200))
      });
    } catch (err) {
      console.error(`Error parsing blog file ${file}:`, err.message);
    }
  }

  posts.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return posts;
}

async function mergeDbPosts(posts) {
  try {
    const sql = getSql();
    if (!sql) return posts;
    const dbPosts = await sql`SELECT * FROM blog_posts WHERE status = 'published' ORDER BY created_at DESC`;
    const existingSlugs = new Set(posts.map(p => p.slug));
    for (const dbp of dbPosts) {
      if (!existingSlugs.has(dbp.slug)) {
        const htmlContent = dbp.content || '';
        posts.push({
          id: dbp.id,
          slug: dbp.slug,
          title: dbp.title,
          meta_title: dbp.meta_title || dbp.title,
          meta_description: dbp.meta_description || '',
          excerpt: dbp.excerpt || '',
          content: htmlContent,
          category: mapCategory(dbp.category || 'dicas'),
          categories: [dbp.category || 'dicas'],
          tags: [],
          image_url: dbp.image_url || null,
          status: dbp.status || 'published',
          created_at: dbp.created_at || new Date(),
          updated_at: dbp.updated_at || new Date(),
          reading_time: Math.max(1, Math.ceil(htmlContent.replace(/<[^>]+>/g, '').split(' ').length / 200))
        });
        existingSlugs.add(dbp.slug);
      }
    }
    posts.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  } catch (err) {
    console.error('Blog DB load error (non-fatal):', err.message);
  }
  return posts;
}

async function loadPosts() {
  if (postsCache) return postsCache;
  let posts = loadFilePosts();
  posts = await mergeDbPosts(posts);
  postsCache = posts;
  return posts;
}

// GET /api/blog/posts - list all published posts
router.get('/posts', async (req, res) => {
  try {
    const all = await loadPosts();
    const posts = all.filter(p => p.status === 'published');
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const offset = (page - 1) * limit;
    const paginated = posts.slice(offset, offset + limit);

    res.json({
      success: true,
      posts: paginated.map(p => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        excerpt: p.excerpt,
        category: p.category,
        categories: p.categories,
        tags: p.tags,
        image_url: p.image_url,
        created_at: p.created_at,
        reading_time: p.reading_time,
        content: p.content.substring(0, 500)
      })),
      total: posts.length,
      page,
      totalPages: Math.ceil(posts.length / limit)
    });
  } catch (err) {
    console.error('Blog list error:', err);
    res.status(500).json({ success: false, message: 'Erro ao carregar posts' });
  }
});

// GET /api/blog/posts/:slug - single post with full content
router.get('/posts/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    const posts = await loadPosts();
    const post = posts.find(p => p.slug === slug || p.slug === req.params.slug);

    if (!post) {
      return res.status(404).json({ success: false, message: 'Post não encontrado' });
    }

    res.json({
      success: true,
      post: {
        id: post.id,
        slug: post.slug,
        title: post.title,
        excerpt: post.excerpt,
        content: post.content,
        category: post.category,
        categories: post.categories,
        tags: post.tags,
        image_url: post.image_url,
        meta_title: post.meta_title,
        meta_description: post.meta_description,
        created_at: post.created_at,
        updated_at: post.updated_at,
        reading_time: post.reading_time
      }
    });
  } catch (err) {
    console.error('Blog single error:', err);
    res.status(500).json({ success: false, message: 'Erro ao carregar post' });
  }
});

// POST: clear cache
router.post('/reload', (req, res) => {
  postsCache = null;
  res.json({ success: true, message: 'Cache limpo' });
});

module.exports = router;
