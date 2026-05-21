import { ButtonView, clickOutsideHandler, ContextualBalloon, Plugin, View, ClassicEditor, Essentials, Paragraph, Bold, Italic, Link, Subscript, Superscript } from 'ckeditor5';

import icon from '../theme/icon.svg';

class FootnotesActionsView extends View {
    constructor(locale) {
        super(locale);

        const t = this.t;
        const bind = this.bindTemplate;

        this.nestedEditor = null;

        this.saveButtonView = new ButtonView(locale);
        this.removeButtonView = new ButtonView(locale);
        this.cancelButtonView = new ButtonView(locale);

        this.saveButtonView.set({
            label: t('Save'),
            withText: true,
        });

        this.removeButtonView.set({
            label: t('Remove footnote'),
            withText: true,
        });

        this.cancelButtonView.set({
            label: t('Cancel'),
            withText: true,
        });

        const children = this.createCollection([
            this.saveButtonView,
            this.removeButtonView,
            this.cancelButtonView,
        ]);

        this.buttonsView = new View(locale);
        this.buttonsView.setTemplate({
            tag: 'div',
            attributes: {
                class: ['ck-footnotes-actions-buttons'],
            },
            children,
        });

        this.setTemplate({
            tag: 'div',
            attributes: {
                class: ['ck', 'ck-footnotes-actions'],
                style: {
                    minWidth: '300px',
                    padding: 'var(--ck-spacing-standard)'
                }
            },
            children: [
                {
                    tag: 'div',
                    attributes: {
                        class: ['ck-footnotes-editor-container']
                    }
                },
                this.buttonsView,
            ],
        });
    }

    focusInput() {
        if (this.nestedEditor) {
            this.nestedEditor.focus();
        }
    }

    getEditorContainer() {
        return this.element.querySelector('.ck-footnotes-editor-container');
    }

    destroy() {
        super.destroy();

        this.saveButtonView.destroy();
        this.removeButtonView.destroy();
        this.cancelButtonView.destroy();
        this.buttonsView.destroy();
    }
}

export default class FootnotesUI extends Plugin {
    static get pluginName() {
        return 'FootnotesUI';
    }

    static get requires() {
        return [ContextualBalloon];
    }

    init() {
        const editor = this.editor;
        const t = editor.t;
        const viewDocument = editor.editing.view.document;

        this._balloon = editor.plugins.get(ContextualBalloon);
        this._actionsView = this._createActionsView();
        this._selectedFootnote = null;

        editor.ui.componentFactory.add('footnotes', (locale) => {
            const insertCommand = editor.commands.get('footnotes');
            const removeCommand = editor.commands.get('removeFootnote');
            const view = new ButtonView(locale);

            view.set({
                label: t('Footnote'),
                icon: icon,
                tooltip: true,
                isToggleable: true,
            });

            view.bind('isOn').to(removeCommand, 'value', (value) => !!value);
            view.bind('isEnabled').to(
                insertCommand,
                'isEnabled',
                removeCommand,
                'isEnabled',
                (canInsert, canRemove) => canInsert || canRemove
            );

            this.listenTo(view, 'execute', () => {
                if (removeCommand.value) {
                    this._showActionsBalloon();
                } else {
                    editor.execute('footnotes');
                    this._showActionsBalloon();
                }

                editor.editing.view.focus();
            });

            return view;
        });

        editor.keystrokes.set('Esc', (data, cancel) => {
            if (this._isActionsVisible) {
                this._hideActionsBalloon();
                cancel();
            }
        });

        clickOutsideHandler({
            emitter: this._actionsView,
            activator: () => this._isActionsVisible,
            contextElements: () => {
                const elements = [this._balloon.view.element];
                
                // Also allow clicks inside the nested editor's balloon (like the link popup)
                if (this._actionsView.nestedEditor) {
                    const nestedBalloon = this._actionsView.nestedEditor.plugins.get(ContextualBalloon);
                    if (nestedBalloon && nestedBalloon.view.element) {
                        elements.push(nestedBalloon.view.element);
                    }
                }
                
                return elements;
            },
            callback: () => {
                this._hideActionsBalloon();
            },
        });

        this.listenTo(viewDocument, 'click', (evt, data) => {
            const footnoteFromClick = getFootnoteFromViewTarget(data, editor.editing.view.domConverter, editor.editing.mapper, editor.model);

            if (footnoteFromClick) {
                this._selectedFootnote = footnoteFromClick;
                this._showActionsBalloon(footnoteFromClick);
                return;
            }

            this._selectedFootnote = null;

            if (!this._isFocusInActionsView()) {
                this._hideActionsBalloon();
            }
        });
    }

    destroy() {
        super.destroy();
        this._actionsView.destroy();
    }

    get _isActionsVisible() {
        return this._balloon.hasView(this._actionsView);
    }

    _createActionsView() {
        const editor = this.editor;
        const actionsView = new FootnotesActionsView(editor.locale);

        this.listenTo(actionsView.saveButtonView, 'execute', () => {
            this._runForSelectedFootnote(() => {
                const text = actionsView.nestedEditor ? actionsView.nestedEditor.getData() : '';
                editor.execute('updateFootnoteText', {
                    text: text,
                });
            });

            this._hideActionsBalloon();
            editor.editing.view.focus();
        });

        this.listenTo(actionsView.removeButtonView, 'execute', () => {
            this._runForSelectedFootnote(() => {
                editor.execute('removeFootnote');
            });

            this._hideActionsBalloon();
            editor.editing.view.focus();
        });

        this.listenTo(actionsView, 'cancel', () => {
            this._hideActionsBalloon();
            editor.editing.view.focus();
        });

        this.listenTo(actionsView.cancelButtonView, 'execute', () => {
            this._hideActionsBalloon();
            editor.editing.view.focus();
        });

        return actionsView;
    }

    _showActionsBalloon(selectedFootnote = null) {
        const footnote = selectedFootnote || this._selectedFootnote || getFootnoteAncestor(this.editor.model.document.selection);

        if (!footnote) {
            return;
        }

        this._selectedFootnote = footnote;
        const existingText = footnote.getAttribute('footnoteText') || '';

        if (this._isActionsVisible) {
            this._refreshBalloonPosition();
            if (this._actionsView.nestedEditor) {
                this._actionsView.nestedEditor.setData(existingText);
                this._actionsView.nestedEditor.focus();
            }
            return;
        }

        this._balloon.add({
            view: this._actionsView,
            position: this._getBalloonPositionData(),
        });

        const container = this._actionsView.getEditorContainer();
        if (container && !this._actionsView.nestedEditor) {
            ClassicEditor.create(container, {
                plugins: [ Essentials, Paragraph, Bold, Italic, Link, Subscript, Superscript ],
                toolbar: [ 'bold', 'italic', 'subscript', 'superscript', 'link' ],
                licenseKey: this.editor.config.get('licenseKey') || 'GPL',
                link: {
                    addTargetToExternalLinks: true,
                    decorators: {
                        openInNewTab: {
                            mode: 'manual',
                            label: 'Open in a new tab',
                            attributes: {
                                target: '_blank',
                                rel: 'noopener noreferrer'
                            }
                        }
                    }
                }
            }).then(nestedEditor => {
                this._actionsView.nestedEditor = nestedEditor;
                
                // Add the ck-reset_all-excluded class to prevent the balloon from stripping styles
                nestedEditor.ui.view.editable.element.classList.add('ck-reset_all-excluded');
                
                // Sometimes the balloon wrapper itself strips styles from the entire nested editor structure.
                // It's safest to also apply it to the main container element:
                nestedEditor.ui.view.element.classList.add('ck-reset_all-excluded');

                nestedEditor.setData(existingText);
                nestedEditor.focus();
            }).catch(err => {
                console.error('Could not initialize nested footnote editor', err);
            });
        }
    }

    _hideActionsBalloon() {
        if (!this._isActionsVisible) {
            return;
        }

        this._selectedFootnote = null;
        this._balloon.remove(this._actionsView);

        if (this._actionsView.nestedEditor) {
            this._actionsView.nestedEditor.destroy().then(() => {
                this._actionsView.nestedEditor = null;
            });
        }
    }

    _runForSelectedFootnote(callback) {
        if (!this._selectedFootnote) {
            return;
        }

        const model = this.editor.model;

        model.change((writer) => {
            writer.setSelection(this._selectedFootnote, 'on');
        });

        callback();
    }

    _isFocusInActionsView() {
        if (!this._actionsView.element) {
            return false;
        }

        const activeElement = this.editor.sourceElement?.ownerDocument?.activeElement || document.activeElement;

        return !!activeElement && this._actionsView.element.contains(activeElement);
    }

    _refreshBalloonPosition() {
        if (this._isActionsVisible) {
            this._balloon.updatePosition(this._getBalloonPositionData());
        }
    }

    _getBalloonPositionData() {
        const editor = this.editor;
        const editableElement = editor.ui.getEditableElement();
        const footnote = this._selectedFootnote || getFootnoteAncestor(editor.model.document.selection);

        return {
            target: () => {
                if (!footnote) {
                    return editableElement || null;
                }

                const viewElement = editor.editing.mapper.toViewElement(footnote);
                const domElement = viewElement ? editor.editing.view.domConverter.mapViewToDom(viewElement) : null;

                return domElement || editableElement || null;
            },
        };
    }
}

function getFootnoteAncestor(selection) {
    const firstPosition = selection.getFirstPosition();

    if (!firstPosition) {
        return null;
    }

    const parent = firstPosition.parent;

    if (parent?.is('element', 'footnote')) {
        return parent;
    }

    const selectedElement = selection.getSelectedElement();
    if (selectedElement?.is('element', 'footnote')) {
        return selectedElement;
    }

    return null;
}

function getFootnoteFromViewTarget(eventData, domConverter, mapper, model) {
    const domTarget = eventData?.domTarget || null;

    if (domTarget?.closest) {
        const domMarker = domTarget.closest('sup.footnote-marker');

        if (domMarker) {
            const footnoteId = domMarker.getAttribute('data-footnote-id') || '';
            const footnoteNumber = `${domMarker.textContent || ''}`.trim();

            if (footnoteId) {
                const modelById = getFootnoteById(model, footnoteId);

                if (modelById) {
                    return modelById;
                }
            }

            if (footnoteNumber) {
                const modelByNumber = getFootnoteByNumber(model, footnoteNumber);

                if (modelByNumber) {
                    return modelByNumber;
                }
            }

            const viewMarker = domConverter.mapDomToView(domMarker);
            const modelFromDomMarker = viewMarker ? mapper.toModelElement(viewMarker) : null;

            if (modelFromDomMarker) {
                return modelFromDomMarker;
            }
        }
    }

    const viewTarget = eventData?.target || domConverter.mapDomToView(domTarget);

    if (!viewTarget) {
        return null;
    }

    let marker = null;
    let current = viewTarget;

    while (current) {
        if (current.is?.('element') && current.hasClass?.('footnote-marker')) {
            marker = current;
            break;
        }

        current = current.parent || null;
    }

    if (!marker) {
        return null;
    }

    return mapper.toModelElement(marker);
}

function getFootnoteById(model, footnoteId) {
    return findFootnote(model, (item) => item.getAttribute('footnoteId') === footnoteId);
}

function getFootnoteByNumber(model, footnoteNumber) {
    return findFootnote(model, (item) => `${item.getAttribute('footnoteNumber') || ''}` === footnoteNumber);
}

function findFootnote(model, predicate) {
    for (const root of model.document.getRoots()) {
        if (root.rootName === '$graveyard') {
            continue;
        }

        for (const item of model.createRangeIn(root).getItems()) {
            if (!item.is('element', 'footnote')) {
                continue;
            }

            if (predicate(item)) {
                return item;
            }
        }
    }

    return null;
}