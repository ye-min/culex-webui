import { SubmarineComponent } from './pages/submarine/submarine.component';
import { NgModule, provideZoneChangeDetection } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { FormsModule } from '@angular/forms';

import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { CoreModule } from './core/core.module';
import { SharedModule } from './shared/shared.module';

import { HomeComponent } from './pages/home/home.component';
import { WritingComponent } from './pages/writing/writing.component';
import { PhotoComponent } from './pages/photo/photo.component';
import { AiComponent } from './pages/ai/ai.component';
import { AboutComponent } from './pages/about/about.component';
import { WritingDetailComponent } from './pages/writing-detail/writing-detail.component';
import { PhotoDetailComponent } from './pages/photo-detail/photo-detail.component';
import { AiDetailComponent } from './pages/ai-detail/ai-detail.component';
import { NavComponent } from './pages/nav/nav.component';
import { ToolsComponent } from './pages/tools/tools.component';
import { PdfConverterComponent } from './pages/pdf-converter/pdf-converter.component';
import { PdfMergerComponent } from './pages/pdf-merger/pdf-merger.component';
import { IpInfoComponent } from './pages/ip-info/ip-info.component';
import { TimestampComponent } from './pages/timestamp/timestamp.component';
import { HashCalcComponent } from './pages/hash-calc/hash-calc.component';
import { MdToPdfComponent } from './pages/md-to-pdf/md-to-pdf.component';
import { WallGalleryComponent } from './pages/wall-gallery/wall-gallery.component';

@NgModule({
  declarations: [
    AppComponent,
    HomeComponent,
    WritingComponent,
    PhotoComponent,
    AiComponent,
    AboutComponent,
    WritingDetailComponent,
    PhotoDetailComponent,
    AiDetailComponent,
    NavComponent,
    ToolsComponent,
    PdfConverterComponent,
    PdfMergerComponent,
    IpInfoComponent,
    TimestampComponent,
    HashCalcComponent,
    MdToPdfComponent,
    SubmarineComponent,
    WallGalleryComponent
  ],
  imports: [
    BrowserModule,
    FormsModule,
    AppRoutingModule,
    CoreModule,
    SharedModule
  ],
  providers: [provideZoneChangeDetection(), provideHttpClient(withInterceptorsFromDi())],
  bootstrap: [AppComponent]
})
export class AppModule { }
