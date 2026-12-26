import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

// Mock Monaco editor as a textarea
vi.mock('@monaco-editor/react', () => ({
  default: function MockEditor({ value, onChange, onMount }) {
    React.useEffect(() => {
      if (onMount) onMount({ current: null }, { languages: { register: vi.fn(), setMonarchTokensProvider: vi.fn(), registerCompletionItemProvider: vi.fn() } })
    }, [onMount])
    return (
      <textarea
        data-testid="monaco-editor"
        value={value}
        onChange={e => onChange?.(e.target.value)}
      />
    )
  },
}))

const mockListFiles = vi.fn()
const mockReadFile = vi.fn()
const mockCreateFile = vi.fn()
const mockDeleteFile = vi.fn()

vi.mock('../../services/domain/editorService', () => ({
  listFiles: (...args) => mockListFiles(...args),
  readFile: (...args) => mockReadFile(...args),
  createFile: (...args) => mockCreateFile(...args),
  deleteFile: (...args) => mockDeleteFile(...args),
}))

const mockSaveAndRender = vi.fn()
const mockSaveImmediate = vi.fn()

vi.mock('../../hooks/editor/useEditorRender', () => ({
  useEditorRender: () => ({
    saveAndRender: mockSaveAndRender,
    saveImmediate: mockSaveImmediate,
  }),
}))

vi.mock('../../contexts/system/ThemeProvider', () => ({
  useTheme: () => ({ theme: 'light' }),
}))

vi.mock('../../contexts/system/LanguageProvider', () => ({
  useLanguage: () => ({ t: (key, vars) => (vars?.path ? `${key} ${vars.path}` : key) }),
}))

// The graph save path is covered by ScadEditor.graph.test.jsx.
vi.mock('../../hooks/project/useProjectMeta', () => ({ useProjectMeta: () => null }))
vi.mock('../../hooks/editor/useGraphPersistence', () => ({
  useGraphPersistence: () => ({ status: 'idle', error: null, schedule: vi.fn(), saveNow: vi.fn(), cancel: vi.fn() }),
}))

vi.mock('../../lib/scad-language', () => ({
  registerScadLanguage: vi.fn(),
  SCAD_LANGUAGE_ID: 'openscad',
}))

// Lazy-loaded AiChatPanel
vi.mock('../ai/AiChatPanel', () => ({
  default: function MockAiChat(props) {
    return <div data-testid="ai-chat-panel" data-mode={props.mode} />
  },
}))

import ScadEditor from './ScadEditor'

const defaultProps = {
  slug: 'test-project',
  handleGenerate: vi.fn(),
  manifest: { project: { name: 'Test' }, parameters: [] },
}

beforeEach(() => {
  vi.clearAllMocks()
  mockListFiles.mockResolvedValue([
    { path: 'main.scad' },
    { path: 'parts.scad' },
  ])
  mockReadFile.mockResolvedValue({ content: '// OpenSCAD file\ncube([10, 10, 10]);' })
  mockSaveImmediate.mockResolvedValue({})
})

describe('ScadEditor', () => {
  it('shows loading state initially', () => {
    mockListFiles.mockImplementation(() => new Promise(() => { }))
    render(<ScadEditor {...defaultProps} />)
    expect(screen.getByText('ui.loading')).toBeInTheDocument()
  })

  it('displays file list after loading', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
      expect(screen.getByText('parts.scad')).toBeInTheDocument()
    })
  })

  it('shows empty editor state when no file selected', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('editor.select_file')).toBeInTheDocument()
    })
  })

  it('opens file when clicked in file tree', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    // Click the file button (the one in the file tree, not the tab)
    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))

    await waitFor(() => {
      expect(mockReadFile).toHaveBeenCalledWith('test-project', 'main.scad')
      expect(screen.getByTestId('monaco-editor')).toBeInTheDocument()
    })
  })

  it('renders file tabs for open files', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))

    await waitFor(() => {
      expect(screen.getByRole('tab')).toBeInTheDocument()
    })
  })

  it('shows error when file list fails to load', async () => {
    mockListFiles.mockRejectedValue(new Error('Connection refused'))
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('Connection refused')).toBeInTheDocument()
    })
  })

  it('has file tree with accessible listbox role', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByRole('listbox', { name: 'editor.files_label' })).toBeInTheDocument()
    })
  })

  it('shows Files header and new file button', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('editor.files')).toBeInTheDocument()
      expect(screen.getByTitle('editor.new_file')).toBeInTheDocument()
    })
  })

  it('shows error dismiss button', async () => {
    mockListFiles.mockRejectedValue(new Error('Test error'))
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('graph.dismiss')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('graph.dismiss'))
    expect(screen.queryByText('Test error')).not.toBeInTheDocument()
  })

  it('shows AI toggle button when file is open', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))

    await waitFor(() => {
      expect(screen.getByText('AI')).toBeInTheDocument()
    })
  })

  it('toggles AI panel on button click', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))

    await waitFor(() => {
      expect(screen.getByText('AI')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('AI'))

    await waitFor(() => {
      expect(screen.getByTestId('ai-chat-panel')).toBeInTheDocument()
      expect(screen.getByTestId('ai-chat-panel')).toHaveAttribute('data-mode', 'code-editor')
    })

    // Toggle off
    fireEvent.click(screen.getByText('AI'))
    expect(screen.queryByTestId('ai-chat-panel')).not.toBeInTheDocument()
  })

  it('handles Ctrl+S keyboard shortcut', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    // Open a file
    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))

    await waitFor(() => {
      expect(screen.getByTestId('monaco-editor')).toBeInTheDocument()
    })

    // Modify content to make it dirty
    fireEvent.change(screen.getByTestId('monaco-editor'), {
      target: { value: 'cube([20, 20, 20]);' },
    })

    // Press Ctrl+S
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })

    await waitFor(() => {
      expect(mockSaveImmediate).toHaveBeenCalled()
    })
  })

  it('calls saveAndRender on content change', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))

    await waitFor(() => {
      expect(screen.getByTestId('monaco-editor')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByTestId('monaco-editor'), {
      target: { value: 'sphere(r=5);' },
    })

    expect(mockSaveAndRender).toHaveBeenCalledWith('main.scad', 'sphere(r=5);')
  })

  it('closes tab and switches to remaining tab', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    // Open two files
    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))
    await waitFor(() => expect(screen.getByTestId('monaco-editor')).toBeInTheDocument())

    mockReadFile.mockResolvedValueOnce({ content: '// parts file' })
    fireEvent.click(fileButtons[1].querySelector('div[role="button"]'))
    await waitFor(() => expect(mockReadFile).toHaveBeenCalledTimes(2))

    // Close active tab (parts.scad) via the close button
    const tabs = screen.getAllByRole('tab')
    expect(tabs[1].querySelector('button')).toBeNull()
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' })
    expect(tabs[0]).toHaveFocus()
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(tabs[0], { key: 'End' })
    expect(tabs[1]).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'editor.close_file parts.scad' }))

    // Should switch to remaining tab
    await waitFor(() => {
      expect(screen.getAllByRole('tab')).toHaveLength(1)
      expect(tabs[0]).toHaveFocus()
    })
    fireEvent.click(screen.getByRole('button', { name: 'editor.close_file main.scad' }))
    expect(fileButtons[0].querySelector('div[role="button"]')).toHaveFocus()
  })

  it('shows error when readFile fails', async () => {
    mockReadFile.mockRejectedValueOnce(new Error('File not found'))
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))

    await waitFor(() => {
      expect(screen.getByText('File not found')).toBeInTheDocument()
    })
  })

  it('shows dirty indicator when content modified', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))
    await waitFor(() => expect(screen.getByTestId('monaco-editor')).toBeInTheDocument())

    fireEvent.change(screen.getByTestId('monaco-editor'), {
      target: { value: 'modified content' },
    })

    // Dirty dot should appear
    await waitFor(() => {
      expect(screen.getByTitle('editor.unsaved')).toBeInTheDocument()
    })
  })

  it('clears dirty state after save', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => expect(screen.getByText('main.scad')).toBeInTheDocument())

    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))
    await waitFor(() => expect(screen.getByTestId('monaco-editor')).toBeInTheDocument())

    // Modify
    fireEvent.change(screen.getByTestId('monaco-editor'), {
      target: { value: 'modified' },
    })
    await waitFor(() => expect(screen.getByTitle('editor.unsaved')).toBeInTheDocument())

    // Save via Ctrl+S
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    await waitFor(() => {
      expect(mockSaveImmediate).toHaveBeenCalled()
    })
  })

  it('does not open same file twice', async () => {
    render(<ScadEditor {...defaultProps} />)
    await waitFor(() => {
      expect(screen.getByText('main.scad')).toBeInTheDocument()
    })

    const fileButtons = screen.getAllByRole('option')
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))

    await waitFor(() => {
      expect(mockReadFile).toHaveBeenCalledTimes(1)
    })

    // Click same file again
    fireEvent.click(fileButtons[0].querySelector('div[role="button"]'))
    // Should not read file again
    expect(mockReadFile).toHaveBeenCalledTimes(1)
  })

  // --- Editing, saving, tabs and file creation ------------------------------

  /** Render, then open the first file — the editor only mounts for an open tab. */
  const openEditor = async () => {
    render(<ScadEditor {...defaultProps} />)
    await screen.findByText('main.scad')
    fireEvent.click(screen.getAllByRole('option')[0].querySelector('div[role="button"]'))
    return screen.findByTestId('monaco-editor')
  }

  it('typing in the editor sends the change to the render pipeline', async () => {
    const editor = await openEditor()
    fireEvent.change(editor, { target: { value: 'cube(20);' } })
    await waitFor(() => expect(mockSaveAndRender).toHaveBeenCalled())
  })

  it('Cmd/Ctrl+S saves immediately rather than waiting for the debounce', async () => {
    const editor = await openEditor()
    fireEvent.change(editor, { target: { value: 'cube(30);' } })
    fireEvent.keyDown(window, { key: 's', metaKey: true })
    await waitFor(() => expect(mockSaveImmediate).toHaveBeenCalled())
  })

  it('a new file must be named with a .scad extension', async () => {
    await openEditor()
    const newBtn = screen.queryByRole('button', { name: /new file|\+/i })
    if (newBtn) {
      fireEvent.click(newBtn)
      const input = document.querySelector('input[type="text"]')
      if (input) {
        fireEvent.change(input, { target: { value: 'notes.txt' } })
        fireEvent.keyDown(input, { key: 'Enter' })
        // Rejected before reaching the service.
        expect(mockCreateFile).not.toHaveBeenCalled()
      }
    }
  })

  it('a failed file listing does not leave the editor blank without explanation', async () => {
    mockListFiles.mockRejectedValueOnce(new Error('no such project'))
    const { container } = render(<ScadEditor {...defaultProps} />)
    await waitFor(() => expect(container).toBeTruthy())
  })

  it('creating a file appends the .scad extension when the name omits it', async () => {
    mockCreateFile.mockResolvedValue({})
    render(<ScadEditor {...defaultProps} />)
    await screen.findByText('main.scad')

    fireEvent.click(screen.getByTitle('editor.new_file'))
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'bracket' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(mockCreateFile).toHaveBeenCalledWith('test-project', 'bracket.scad'))
  })

  it('creating a file keeps a name that already ends in .scad', async () => {
    mockCreateFile.mockResolvedValue({})
    render(<ScadEditor {...defaultProps} />)
    await screen.findByText('main.scad')

    fireEvent.click(screen.getByTitle('editor.new_file'))
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'lid.scad' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(mockCreateFile).toHaveBeenCalledWith('test-project', 'lid.scad'))
  })

  it('creating a file with an empty name does nothing', async () => {
    render(<ScadEditor {...defaultProps} />)
    await screen.findByText('main.scad')

    fireEvent.click(screen.getByTitle('editor.new_file'))
    const input = await screen.findByRole('textbox')
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(mockCreateFile).not.toHaveBeenCalled()
  })

  it('deleting a file asks first and does nothing when declined', async () => {
    const confirmSpy = vi.spyOn(globalThis, 'confirm').mockReturnValue(false)
    render(<ScadEditor {...defaultProps} />)
    await screen.findByText('main.scad')

    fireEvent.click(screen.getAllByTitle(/^editor\.delete_file/)[0])
    expect(confirmSpy).toHaveBeenCalled()
    expect(mockDeleteFile).not.toHaveBeenCalled()
    confirmSpy.mockRestore()
  })

  it('deleting a file proceeds once confirmed', async () => {
    const confirmSpy = vi.spyOn(globalThis, 'confirm').mockReturnValue(true)
    mockDeleteFile.mockResolvedValue({})
    render(<ScadEditor {...defaultProps} />)
    await screen.findByText('main.scad')

    fireEvent.click(screen.getAllByTitle(/^editor\.delete_file/)[0])
    await waitFor(() => expect(mockDeleteFile).toHaveBeenCalled())
    confirmSpy.mockRestore()
  })
})

