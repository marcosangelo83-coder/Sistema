import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderShell } from '../src/views/shell-view.js';

class TestElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.textContent = '';
  }

  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
}

function descendants(node) {
  return [node, ...node.children.flatMap(descendants)];
}

function renderMenus(profile) {
  vi.stubGlobal('document', { createElement: (tag) => new TestElement(tag) });
  const root = new TestElement('main');
  renderShell(root, profile ? { email: 'teste@example.invalid' } : null, profile, 'dashboard');
  return descendants(root).filter((node) => node.className === 'nav-menu').map((menu) => ({
    label: menu.children[0].textContent,
    pages: descendants(menu).filter((node) => node.dataset.page).map((node) => node.dataset.page)
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe('navegação por módulos', () => {
  it('apresenta o cadastro como iniciativas mantendo o identificador existente', () => {
    vi.stubGlobal('document', { createElement: (tag) => new TestElement(tag) });
    const root = new TestElement('main');
    renderShell(root, null, null, 'dashboard');
    const item = descendants(root).find((node) => node.dataset.page === 'demandas');
    expect(item.textContent).toBe('Iniciativas');
  });

  it('oferece consulta pública e mantém dados de orçamento restritos', () => {
    expect(renderMenus(null)).toEqual([
      { label: 'Iniciativas', pages: ['dashboard', 'demandas'] },
      { label: 'Orçamento', pages: ['orcamento-restrito'] }
    ]);
  });

  it('separa orçamento dos demais cadastros conforme o perfil', () => {
    const admin = renderMenus({ perfil: 'ADMINISTRADOR' });
    expect(admin[0].pages).toContain('demandas');
    expect(admin[0].pages).toContain('perfis');
    expect(admin[0].pages).not.toContain('orcamentos');
    expect(admin[1].pages).toEqual(['gestao-orcamentaria', 'orcamentos']);
    expect(renderMenus({ perfil: 'COORDENADOR' })).toEqual([
      { label: 'Iniciativas', pages: ['dashboard', 'demandas'] }
    ]);
    expect(renderMenus({ perfil: 'GESTOR' })[1].pages).toEqual(['gestao-orcamentaria']);
  });
});
