import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { WallGalleryComponent } from './wall-gallery.component';

const STORAGE_KEY = 'gallery_wall_v7';

describe('WallGalleryComponent', () => {
  let fixture: ComponentFixture<WallGalleryComponent>;
  let shadow: ShadowRoot;

  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
    TestBed.configureTestingModule({
      declarations: [WallGalleryComponent],
      imports: [RouterModule.forRoot([])]
    });
    fixture = TestBed.createComponent(WallGalleryComponent);
    fixture.detectChanges();
    shadow = fixture.nativeElement.shadowRoot!;
  });

  afterEach(() => {
    fixture.destroy();
    localStorage.removeItem(STORAGE_KEY);
  });

  it('mounts default blueprint stage with 6 demo frames and 3 specs', () => {
    expect(shadow.querySelectorAll('.bp-frame').length).toBe(6);
    expect(shadow.querySelectorAll('.spec-row').length).toBe(3);
    expect(shadow.getElementById('blueprintStage')?.classList.contains('hidden')).toBeFalse();
    expect(shadow.getElementById('previewStage')?.classList.contains('hidden')).toBeTrue();
  });

  it('adds a frame from spec library and supports undo / redo', () => {
    const addBtn = shadow.querySelector<HTMLButtonElement>('[data-add-spec="A"]')!;
    addBtn.click();
    expect(shadow.querySelectorAll('.bp-frame').length).toBe(7);
    expect(shadow.getElementById('selMeta')?.textContent).toContain('A3');

    const undoBtn = shadow.getElementById('btnUndo') as HTMLButtonElement;
    const redoBtn = shadow.getElementById('btnRedo') as HTMLButtonElement;
    expect(undoBtn.disabled).toBeFalse();

    undoBtn.click();
    expect(shadow.querySelectorAll('.bp-frame').length).toBe(6);

    redoBtn.click();
    expect(shadow.querySelectorAll('.bp-frame').length).toBe(7);
  });

  it('switches to preview mode, renders 6 preview frames, and updates edge/lighting controls', () => {
    const previewBtn = shadow.getElementById('btnModePreview') as HTMLButtonElement;
    previewBtn.click();

    expect(shadow.getElementById('leftSidebar')?.classList.contains('hidden')).toBeTrue();
    expect(shadow.getElementById('previewStage')?.classList.contains('hidden')).toBeFalse();
    expect(shadow.getElementById('previewDock')?.classList.contains('hidden')).toBeFalse();
    expect(shadow.querySelectorAll('.preview-frame').length).toBe(6);

    const outerLeftBtn = shadow.querySelector<HTMLButtonElement>('#leftEdgeSeg button[data-edge="outer"]')!;
    outerLeftBtn.click();
    expect(outerLeftBtn.classList.contains('active')).toBeTrue();
    expect(shadow.getElementById('previewSvg')?.innerHTML).toContain('pvOuter_left');

    const spotBtn = shadow.querySelector<HTMLButtonElement>('#lightingSeg button[data-light="spot"]')!;
    spotBtn.click();
    expect(spotBtn.classList.contains('active')).toBeTrue();
    expect(shadow.getElementById('previewSvg')?.innerHTML).toContain('pvSpotWash1');
  });

  it('switches between saved slots independently', () => {
    const slot2Btn = shadow.querySelector<HTMLButtonElement>('#slotSwitcher button[data-slot="1"]')!;
    slot2Btn.click();
    expect(shadow.querySelectorAll('.bp-frame').length).toBe(0);

    const slot1Btn = shadow.querySelector<HTMLButtonElement>('#slotSwitcher button[data-slot="0"]')!;
    slot1Btn.click();
    expect(shadow.querySelectorAll('.bp-frame').length).toBe(6);
  });

  it('opens and closes the export coordinates modal with 6 rows', () => {
    const exportBtn = shadow.getElementById('btnExport') as HTMLButtonElement;
    exportBtn.click();

    const modal = shadow.getElementById('exportModal')!;
    expect(modal.classList.contains('open')).toBeTrue();
    expect(shadow.querySelectorAll('#exportTbody tr').length).toBe(6);

    const closeBtn = shadow.getElementById('btnCloseModal') as HTMLButtonElement;
    closeBtn.click();
    expect(modal.classList.contains('open')).toBeFalse();
  });

  it('does not delete a selected frame when Backspace is pressed inside a Shadow DOM input', () => {
    shadow.querySelector<HTMLButtonElement>('[data-add-spec="A"]')!.click();
    expect(shadow.querySelectorAll('.bp-frame').length).toBe(7);

    const inpWallW = shadow.getElementById('inpWallW') as HTMLInputElement;
    inpWallW.focus();
    inpWallW.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Backspace',
      bubbles: true,
      composed: true,
      cancelable: true
    }));

    expect(shadow.querySelectorAll('.bp-frame').length).toBe(7);
  });

  it('renders compact gap labels above the frames layer without occlusion or per-label cm', () => {
    const gapLabels = shadow.getElementById('gapLabels')!;
    const framesLayer = shadow.getElementById('bpFramesLayer')!;
    const annLabels = shadow.getElementById('annotationLabels')!;
    const labels = Array.from(gapLabels.querySelectorAll('.dim-label-gap'));
    const allDimLabels = [
      ...Array.from(annLabels.querySelectorAll('.dim-label')),
      ...labels
    ];

    expect(labels.length).toBeGreaterThan(0);
    expect(labels.some((el) => el.textContent?.trim() === '5.0')).toBeTrue();
    expect(allDimLabels.some((el) => /cm/i.test(el.textContent ?? ''))).toBeFalse();
    expect(shadow.getElementById('statusLegend')?.textContent).toContain('单位: cm');
    expect(shadow.getElementById('legendGapText')?.textContent?.trim()).toBe('5.0');
    expect(Number(getComputedStyle(gapLabels).zIndex)).toBeGreaterThan(Number(getComputedStyle(framesLayer).zIndex));
  });

  it('uses English filenames when exporting blueprint PNG', () => {
    let downloadedName = '';
    const clickSpy = spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      downloadedName = this.download;
    });

    (shadow.getElementById('btnExportPng') as HTMLButtonElement).click();

    expect(clickSpy).toHaveBeenCalled();
    expect(downloadedName).toBe('wall-gallery-blueprint-plan-1.png');
  });
});
