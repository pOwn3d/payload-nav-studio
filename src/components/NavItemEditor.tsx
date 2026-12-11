'use client'

import React, { useEffect, useId, useState } from 'react'
import { IconPicker } from './IconPicker.js'
import { usePluginTranslation } from '../hooks/usePluginTranslation.js'
import type { NavItemConfig, LocalizedString } from '../types.js'
import { isMultiLang, isSafeHref, labelLanguages, resolveLabel, trimLabel } from '../utils.js'

interface NavItemEditorProps {
  item: NavItemConfig
  onSave: (item: NavItemConfig) => void
  onCancel: () => void
}

export const NavItemEditor: React.FC<NavItemEditorProps> = ({ item, onSave, onCancel }) => {
  const { t, i18n, languageOptions } = usePluginTranslation()

  // Multi-lang state for label
  const [useMultiLang, setUseMultiLang] = useState(() => isMultiLang(item.label))
  const [label, setLabel] = useState(() => resolveLabel(item.label, i18n.language, i18n.fallbackLanguage as string))
  const [labelRecord, setLabelRecord] = useState<Record<string, string>>(() => {
    if (isMultiLang(item.label)) return { ...item.label }
    const fallback = resolveLabel(item.label, i18n.language, i18n.fallbackLanguage as string)
    return { [i18n.language]: fallback }
  })

  const [href, setHref] = useState(item.href)
  const [icon, setIcon] = useState(item.icon)
  const [matchPrefix, setMatchPrefix] = useState(item.matchPrefix ?? false)
  const [showIconPicker, setShowIconPicker] = useState(false)
  const [children, setChildren] = useState<NavItemConfig[]>(item.children || [])
  const [editingChildIndex, setEditingChildIndex] = useState<number | null>(null)
  const [childDraft, setChildDraft] = useState<{ label: LocalizedString; href: string; icon: string }>({ label: '', href: '', icon: '#888888' })

  const getResolvedLabel = (): string => {
    if (useMultiLang) return labelRecord[i18n.language] || Object.values(labelRecord).find(Boolean) || ''
    return label
  }

  const getFinalLabel = (): LocalizedString => trimLabel(useMultiLang ? labelRecord : label)

  const availableLangs = labelLanguages(languageOptions, i18n.language, labelRecord)
  const childLangs = labelLanguages(languageOptions, i18n.language, childDraft.label)

  const handleSave = () => {
    // Same rule as the server-side validator (isSafeHref): relative paths only.
    const trimmedHref = href.trim()
    if (!isSafeHref(trimmedHref)) {
      alert('URL must be a relative path starting with /')
      return
    }

    const finalLabel = getFinalLabel()
    onSave({
      ...item,
      label: finalLabel || item.label,
      href: trimmedHref || item.href,
      icon,
      matchPrefix,
      children: children.length > 0 ? children : undefined,
    })
  }

  const addChild = () => {
    const newChild: NavItemConfig = {
      id: `child-${Date.now()}`,
      label: '',
      href: '',
      icon: '#888888',
    }
    setChildren([...children, newChild])
    setEditingChildIndex(children.length)
    setChildDraft({ label: useMultiLang ? {} : '', href: '', icon: '#888888' })
  }

  const startEditChild = (index: number) => {
    const child = children[index]
    setEditingChildIndex(index)
    setChildDraft({
      label: child.label,
      href: child.href,
      icon: child.icon,
    })
  }

  const saveChild = () => {
    if (editingChildIndex === null) return
    const trimmedLabel = trimLabel(childDraft.label)
    const trimmedHref = childDraft.href.trim()
    if (!trimmedLabel) {
      // If label is empty, remove the child (was a cancelled new child)
      removeChild(editingChildIndex)
      return
    }
    // Children bypassed href validation entirely — the server rejects unsafe
    // hrefs, so check here too instead of failing the whole save later.
    if (!isSafeHref(trimmedHref)) {
      alert('URL must be a relative path starting with /')
      return
    }
    const updated = [...children]
    updated[editingChildIndex] = {
      ...updated[editingChildIndex],
      label: trimmedLabel,
      href: trimmedHref,
      icon: childDraft.icon || '#888888',
    }
    setChildren(updated)
    setEditingChildIndex(null)
  }

  const cancelEditChild = () => {
    if (editingChildIndex !== null) {
      const childLabel = resolveLabel(children[editingChildIndex].label, i18n.language, i18n.fallbackLanguage as string)
      if (!childLabel) {
        // Was a new empty child — remove it
        removeChild(editingChildIndex)
      }
    }
    setEditingChildIndex(null)
  }

  const removeChild = (index: number) => {
    setChildren(children.filter((_, i) => i !== index))
    if (editingChildIndex === index) setEditingChildIndex(null)
  }

  const moveChild = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= children.length) return
    const updated = [...children]
    ;[updated[index], updated[target]] = [updated[target], updated[index]]
    setChildren(updated)
    if (editingChildIndex === index) setEditingChildIndex(target)
    else if (editingChildIndex === target) setEditingChildIndex(index)
  }

  // `useId()` rather than literal ids: the customizer can mount this editor
  // several times in one page, and duplicated ids break the very `htmlFor`
  // association they are here to create.
  const fieldId = useId()
  const labelId = `${fieldId}-label`
  const hrefId = `${fieldId}-href`
  const titleId = `${fieldId}-title`
  const childLabelId = `${fieldId}-child-label`
  const childHrefId = `${fieldId}-child-href`
  const childIconId = `${fieldId}-child-icon`

  // Keyboard parity with the click-outside dismissal below. Without it, closing
  // the dialog was mouse-only.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    // `role="presentation"` on the backdrop and the `target === currentTarget`
    // test replace the previous pair of handlers: the inner element carried an
    // `onClick` whose only job was `stopPropagation`, which made a plain
    // container look like a control to assistive technology.
    <div
      className="admin-nav-modal-overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      {/* `role="dialog"` + `aria-labelledby` announce the container and name it.
          `aria-modal` is deliberately NOT claimed: nothing confines Tab to this
          subtree yet, and telling assistive technology the rest of the page is
          inert while it is still reachable by keyboard is worse than saying
          nothing. Escape closes it, which is the parity the backdrop click
          was missing. */}
      <div
        className="admin-nav-modal admin-nav-modal--md"
        role="dialog"
        aria-labelledby={titleId}
      >
        <h3 className="admin-nav-modal__title" id={titleId}>
          {t('plugin-admin-nav:editItem')}
        </h3>

        {/* Label */}
        <div className="admin-nav-modal__field-group">
          <div className="admin-nav-modal__field-row">
            {/* In multi-language mode the single input is replaced by one per
                language, so the shared label points at the first of them rather
                than at an id nothing renders. */}
            <label
              className="admin-nav-modal__label admin-nav-modal__label--inline"
              htmlFor={useMultiLang ? `${labelId}-${availableLangs[0]}` : labelId}
            >
              {t('plugin-admin-nav:labelField')}
            </label>
            <label className="admin-nav-modal__multilang-toggle">
              <input
                type="checkbox"
                checked={useMultiLang}
                onChange={(e) => {
                  setUseMultiLang(e.target.checked)
                  if (e.target.checked && label.trim()) {
                    setLabelRecord((prev) => ({ ...prev, [i18n.language]: label.trim() }))
                  } else if (!e.target.checked) {
                    setLabel(getResolvedLabel())
                  }
                }}
              />
              {t('plugin-admin-nav:multiLang')}
            </label>
          </div>

          {useMultiLang ? (
            <div className="admin-nav-modal__multilang-fields">
              {availableLangs.map((lang) => (
                <div key={lang} className="admin-nav-modal__lang-row">
                  {/* The language code is the only per-input name available, so
                      it is a real <label> rather than a decorative <span>. */}
                  <label className="admin-nav-modal__lang-code" htmlFor={`${labelId}-${lang}`}>{lang}</label>
                  <input
                    type="text"
                    id={`${labelId}-${lang}`}
                    aria-label={`${t('plugin-admin-nav:labelField')} (${lang})`}
                    value={labelRecord[lang] || ''}
                    onChange={(e) => setLabelRecord((prev) => ({ ...prev, [lang]: e.target.value }))}
                    className="admin-nav-modal__input"
                    autoFocus={lang === i18n.language}
                  />
                </div>
              ))}
            </div>
          ) : (
            <input type="text" id={labelId} value={label} onChange={(e) => setLabel(e.target.value)} className="admin-nav-modal__input" />
          )}
        </div>

        {/* URL */}
        <div className="admin-nav-modal__field-group">
          <label className="admin-nav-modal__label" htmlFor={hrefId}>{t('plugin-admin-nav:urlField')}</label>
          <input type="text" id={hrefId} value={href} onChange={(e) => setHref(e.target.value)} className="admin-nav-modal__input" />
        </div>

        {/* Icon */}
        <div className="admin-nav-modal__field-group admin-nav-modal__field-group--relative">
          {/* A <label> cannot name a <button>: `htmlFor` only targets form
              controls, so this caption is a <span> (the class already carries
              `display: block`, so nothing moves) and the button names itself.
              The name includes the current value because the button's only
              content is the icon name — or, for a colour, a bare dot with no
              text at all. */}
          <span className="admin-nav-modal__label">{t('plugin-admin-nav:iconField')}</span>
          <button
            type="button"
            onClick={() => setShowIconPicker(!showIconPicker)}
            aria-expanded={showIconPicker}
            aria-label={`${t('plugin-admin-nav:iconField')}: ${icon}`}
            className="admin-nav-modal__input admin-nav-modal__input--icon-btn"
          >
            {icon.startsWith('#') ? (
              <span className="admin-nav-modal__icon-dot" style={{ backgroundColor: icon }} />
            ) : (
              <span className="admin-nav-modal__icon-name">{icon}</span>
            )}
          </button>
          {showIconPicker && (
            <IconPicker value={icon} onChange={setIcon} onClose={() => setShowIconPicker(false)} />
          )}
        </div>

        {/* matchPrefix */}
        <div className="admin-nav-modal__field-group--lg">
          <label className="admin-nav-modal__checkbox-label">
            <input
              type="checkbox"
              checked={matchPrefix}
              onChange={(e) => setMatchPrefix(e.target.checked)}
            />
            {t('plugin-admin-nav:matchPrefix')}
          </label>
        </div>

        {/* Children / Sous-menus */}
        <div className="admin-nav-submenus">
          <div className={`admin-nav-submenus__header${children.length > 0 ? ' admin-nav-submenus__header--has-items' : ''}`}>
            <span className="admin-nav-submenus__title">
              {t('plugin-admin-nav:submenus')} ({children.length})
            </span>
            <button
              type="button"
              onClick={addChild}
              disabled={editingChildIndex !== null}
              className="admin-nav-submenus__add-btn"
            >
              {t('plugin-admin-nav:addSubmenu')}
            </button>
          </div>

          {children.length === 0 && editingChildIndex === null && (
            <div className="admin-nav-submenus__empty">
              {t('plugin-admin-nav:noSubmenus')}
            </div>
          )}

          {children.map((child, index) => (
            <div key={child.id} className="admin-nav-submenus__child-wrapper">
              {/* Child display row */}
              {editingChildIndex !== index && (
                <div className="admin-nav-submenus__child-row">
                  {/* Icon dot or icon name */}
                  {child.icon.startsWith('#') ? (
                    <span className="admin-nav-submenus__child-dot" style={{ backgroundColor: child.icon }} />
                  ) : (
                    <span className="admin-nav-submenus__child-bullet">&#x25CF;</span>
                  )}
                  {/* Label + href */}
                  <span className="admin-nav-submenus__child-label">
                    {resolveLabel(child.label, i18n.language, i18n.fallbackLanguage as string) || <em>{t('plugin-admin-nav:noLabel')}</em>}
                  </span>
                  <span className="admin-nav-submenus__child-href">
                    {child.href}
                  </span>
                  {/* Action buttons */}
                  <div className="admin-nav-submenus__child-actions">
                    <button type="button" onClick={() => moveChild(index, -1)} disabled={index === 0} title={t('plugin-admin-nav:moveUp')} aria-label={t('plugin-admin-nav:moveUp')}
                      className={`admin-nav-submenus__child-action-btn ${index === 0 ? 'admin-nav-submenus__child-action-btn--disabled' : 'admin-nav-submenus__child-action-btn--enabled'}`}>&#x2191;</button>
                    <button type="button" onClick={() => moveChild(index, 1)} disabled={index === children.length - 1} title={t('plugin-admin-nav:moveDown')} aria-label={t('plugin-admin-nav:moveDown')}
                      className={`admin-nav-submenus__child-action-btn ${index === children.length - 1 ? 'admin-nav-submenus__child-action-btn--disabled' : 'admin-nav-submenus__child-action-btn--enabled'}`}>&#x2193;</button>
                    <button type="button" onClick={() => startEditChild(index)} title={t('plugin-admin-nav:edit')} aria-label={t('plugin-admin-nav:edit')}
                      className="admin-nav-submenus__child-action-btn admin-nav-submenus__child-action-btn--enabled">&#x270F;&#xFE0F;</button>
                    <button type="button" onClick={() => removeChild(index)} title={t('plugin-admin-nav:delete')} aria-label={t('plugin-admin-nav:delete')}
                      className="admin-nav-submenus__child-action-btn admin-nav-submenus__child-action-btn--delete">&#x2715;</button>
                  </div>
                </div>
              )}

              {/* Inline edit form */}
              {editingChildIndex === index && (
                <div className="admin-nav-submenus__edit-form">
                  <div className="admin-nav-submenus__edit-field">
                    <label
                      className="admin-nav-submenus__edit-label"
                      htmlFor={isMultiLang(childDraft.label) ? `${childLabelId}-${childLangs[0]}` : childLabelId}
                    >
                      {t('plugin-admin-nav:labelField')}
                    </label>
                    {isMultiLang(childDraft.label) ? (
                      <div className="admin-nav-modal__multilang-fields">
                        {childLangs.map((lang) => (
                          <div key={lang} className="admin-nav-modal__lang-row">
                            <label className="admin-nav-modal__lang-code" htmlFor={`${childLabelId}-${lang}`}>{lang}</label>
                            <input
                              type="text"
                              id={`${childLabelId}-${lang}`}
                              aria-label={`${t('plugin-admin-nav:labelField')} (${lang})`}
                              value={(childDraft.label as Record<string, string>)[lang] || ''}
                              onChange={(e) =>
                                setChildDraft({
                                  ...childDraft,
                                  label: { ...(childDraft.label as Record<string, string>), [lang]: e.target.value },
                                })
                              }
                              className="admin-nav-submenus__edit-input"
                              autoFocus={lang === i18n.language}
                            />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <input type="text" id={childLabelId} value={childDraft.label} onChange={(e) => setChildDraft({ ...childDraft, label: e.target.value })}
                        className="admin-nav-submenus__edit-input" autoFocus placeholder={t('plugin-admin-nav:childLabelPlaceholder')} />
                    )}
                  </div>
                  <div className="admin-nav-submenus__edit-field">
                    <label className="admin-nav-submenus__edit-label" htmlFor={childHrefId}>{t('plugin-admin-nav:urlField')}</label>
                    <input type="text" id={childHrefId} value={childDraft.href} onChange={(e) => setChildDraft({ ...childDraft, href: e.target.value })}
                      className="admin-nav-submenus__edit-input" placeholder={t('plugin-admin-nav:childUrlPlaceholder')} />
                  </div>
                  <div className="admin-nav-submenus__edit-field--last">
                    <label className="admin-nav-submenus__edit-label" htmlFor={childIconId}>{t('plugin-admin-nav:childIconLabel')}</label>
                    <input type="text" id={childIconId} value={childDraft.icon} onChange={(e) => setChildDraft({ ...childDraft, icon: e.target.value })}
                      className="admin-nav-submenus__edit-input" placeholder={t('plugin-admin-nav:childIconPlaceholder')} />
                  </div>
                  <div className="admin-nav-submenus__edit-actions">
                    <button type="button" onClick={cancelEditChild} className="admin-nav-submenus__edit-cancel">
                      {t('plugin-admin-nav:cancel')}
                    </button>
                    <button type="button" onClick={saveChild} className="admin-nav-submenus__edit-ok">
                      {t('plugin-admin-nav:ok')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="admin-nav-modal__actions">
          <button type="button" onClick={onCancel} className="admin-nav-btn--secondary">
            {t('plugin-admin-nav:cancel')}
          </button>
          <button type="button" onClick={handleSave} className="admin-nav-btn--primary">
            {t('plugin-admin-nav:save')}
          </button>
        </div>
      </div>
    </div>
  )
}
