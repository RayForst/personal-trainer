'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { showToast } from '@/lib/toast'
import { confirmAction } from '../../components/ConfirmDialog'

interface MuscleGroup {
  id: string
  name: string
  order?: number | null
  description?: string | null
  createdAt: string
  updatedAt: string
}

const emptyForm = {
  name: '',
  order: 0,
  description: '',
}

interface MuscleGroupsPageProps {
  embedded?: boolean
}

export default function MuscleGroupsPage({ embedded = false }: MuscleGroupsPageProps = {}) {
  const [groups, setGroups] = useState<MuscleGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingGroup, setEditingGroup] = useState<MuscleGroup | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const fetchGroups = useCallback(async () => {
    try {
      const res = await fetch('/api/muscle-groups')
      if (!res.ok) throw new Error('Failed to fetch')
      const data = await res.json()
      setGroups(data.docs || [])
    } catch (error) {
      console.error('Error fetching muscle groups:', error)
      showToast.error('Ошибка загрузки групп мышц')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchGroups()
  }, [fetchGroups])

  const openCreateModal = () => {
    setEditingGroup(null)
    setForm(emptyForm)
    setShowModal(true)
  }

  const openEditModal = (group: MuscleGroup) => {
    setEditingGroup(group)
    setForm({
      name: group.name,
      order: group.order ?? 0,
      description: group.description || '',
    })
    setShowModal(true)
  }

  const closeModal = () => {
    setShowModal(false)
    setEditingGroup(null)
    setForm(emptyForm)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) {
      showToast.error('Введите название группы мышц')
      return
    }

    setSaving(true)
    try {
      const url = editingGroup ? `/api/muscle-groups/${editingGroup.id}` : '/api/muscle-groups'
      const method = editingGroup ? 'PUT' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          order: form.order,
          description: form.description.trim() || null,
        }),
      })

      if (!res.ok) throw new Error('Failed to save')

      showToast.success(editingGroup ? 'Группа обновлена' : 'Группа создана')
      closeModal()
      fetchGroups()
    } catch (error) {
      console.error('Error saving muscle group:', error)
      showToast.error('Ошибка сохранения')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (group: MuscleGroup) => {
    const confirmed = await confirmAction(`Удалить группу мышц "${group.name}"?`)
    if (!confirmed) return

    try {
      const res = await fetch(`/api/muscle-groups/${group.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Failed to delete')

      showToast.success('Группа удалена')
      fetchGroups()
    } catch (error) {
      console.error('Error deleting muscle group:', error)
      showToast.error('Ошибка удаления')
    }
  }

  const content = (
    <main className="center-content flex flex-col gap-6 p-6 min-w-0 w-full">
      <div className="w-full max-w-[700px] mx-auto">
        <div className="flex justify-between items-center gap-4 flex-wrap mb-6">
          <h1 className="m-0 t-page-title">Группы мышц</h1>
          <button
            className="border border-green-600 text-green-600 px-4 py-2 rounded text-sm font-medium cursor-pointer transition-all duration-200 hover:bg-green-600 hover:text-white"
            onClick={openCreateModal}
          >
            + Добавить группу
          </button>
        </div>

        <p className="text-gray-500 text-sm mb-6">
          Управляйте списком групп мышц для упражнений. Добавляйте свои группы или редактируйте существующие.
        </p>

        {loading ? (
          <div className="text-center text-gray-500 py-12 bg-white rounded-xl shadow-sm text-lg">
            Загрузка...
          </div>
        ) : groups.length === 0 ? (
          <div className="text-center text-gray-500 py-12 bg-white rounded-xl shadow-sm text-lg">
            Нет групп мышц. Добавьте первую группу!
          </div>
        ) : (
          <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="py-3 px-4 font-semibold text-gray-600 text-sm">Порядок</th>
                  <th className="py-3 px-4 font-semibold text-gray-600 text-sm">Название</th>
                  <th className="py-3 px-4 font-semibold text-gray-600 text-sm hidden sm:table-cell">Описание</th>
                  <th className="py-3 px-4 w-24 text-right font-semibold text-gray-600 text-sm">Действия</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group.id} className="border-b border-gray-100 hover:bg-gray-50/50">
                    <td className="py-3 px-4 text-gray-600">{group.order ?? 0}</td>
                    <td className="py-3 px-4 font-medium text-gray-800">{group.name}</td>
                    <td className="py-3 px-4 text-gray-500 text-sm max-w-[200px] truncate hidden sm:table-cell">
                      {group.description || '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex gap-2 justify-end">
                        <button
                          className="flex items-center justify-center w-9 h-9 rounded-md bg-gray-100 border border-gray-200 text-blue-600 hover:bg-blue-50 hover:border-blue-100 transition-colors"
                          onClick={() => openEditModal(group)}
                          title="Редактировать"
                        >
                          <Pencil size={18} strokeWidth={2} aria-hidden />
                        </button>
                        <button
                          className="flex items-center justify-center w-9 h-9 rounded-md bg-gray-100 border border-gray-200 text-red-500 hover:bg-red-50 hover:border-red-100 transition-colors"
                          onClick={() => handleDelete(group)}
                          title="Удалить"
                        >
                          <Trash2 size={18} strokeWidth={2} aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-[1000] p-4"
          onClick={closeModal}
        >
          <div
            className="bg-white rounded-xl w-full max-w-[500px] shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center p-6 border-b border-gray-200 shrink-0">
              <h2 className="m-0 t-section-title">
                {editingGroup ? 'Редактировать группу' : 'Новая группа мышц'}
              </h2>
              <button
                className="bg-transparent border-none text-3xl leading-none text-gray-500 cursor-pointer p-2 -m-2 rounded hover:bg-gray-100 hover:text-gray-800 transition-colors shrink-0"
                onClick={closeModal}
              >
                ×
              </button>
            </div>
            <form className="p-6 flex flex-col gap-6" onSubmit={handleSubmit}>
              <div className="flex flex-col gap-2">
                <label className="font-semibold text-gray-600 text-sm">Название *</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Например: Предплечья и мышцы хвата"
                  className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
                  required
                  autoFocus
                />
              </div>
              <div className="flex flex-col gap-2">
                <label className="font-semibold text-gray-600 text-sm">Порядок сортировки</label>
                <input
                  type="number"
                  value={form.order}
                  onChange={(e) => setForm({ ...form, order: parseInt(e.target.value, 10) || 0 })}
                  className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600"
                />
                <p className="text-xs text-gray-500">Меньшее число — выше в списке</p>
              </div>
              <div className="flex flex-col gap-2">
                <label className="font-semibold text-gray-600 text-sm">Описание (опционально)</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Краткое описание группы..."
                  rows={2}
                  className="py-3 px-3 border-2 border-gray-200 rounded-lg text-base transition-colors focus:outline-none focus:border-blue-600 focus:shadow-[0_0_0_3px_rgba(0,123,255,0.1)]"
                />
              </div>
              <div className="flex justify-between items-center mt-4 pt-4 border-t border-gray-200">
                <button
                  type="button"
                  className="py-3 px-6 bg-transparent text-gray-600 border border-gray-300 rounded-md text-base font-medium cursor-pointer transition-colors hover:bg-gray-100 hover:border-gray-400"
                  onClick={closeModal}
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="py-3 px-6 bg-green-600 border-none rounded-md text-base font-semibold cursor-pointer transition-colors hover:bg-green-700 disabled:opacity-60 disabled:cursor-not-allowed"
                  disabled={saving}
                >
                  {saving ? 'Сохранение...' : editingGroup ? 'Сохранить' : 'Создать'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  )

  if (embedded) {
    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-y-auto">
        {content}
      </div>
    )
  }

  return (
    <div className="triptych-container relative flex w-full h-[calc(100vh-var(--header-height))] mt-[var(--header-height)] overflow-hidden">
      {content}
    </div>
  )
}
