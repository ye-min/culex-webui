import { AfterViewInit, Component, ElementRef, OnDestroy, ViewEncapsulation } from '@angular/core';
import { mountWallGallery } from './wall-gallery-engine';

@Component({
  standalone: false,
  selector: 'app-wall-gallery',
  templateUrl: './wall-gallery.component.html',
  styleUrls: ['./wall-gallery.component.css'],
  encapsulation: ViewEncapsulation.ShadowDom
})
export class WallGalleryComponent implements AfterViewInit, OnDestroy {
  private cleanup?: () => void;

  constructor(private host: ElementRef<HTMLElement>) {}

  ngAfterViewInit(): void {
    const shadow = this.host.nativeElement.shadowRoot;
    if (shadow) {
      this.cleanup = mountWallGallery(shadow);
    }
  }

  ngOnDestroy(): void {
    this.cleanup?.();
  }
}
