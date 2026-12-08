import { Component } from '@angular/core';

// Decorative illustrations for the home-page action boxes, one component per SVG file. The
// SVG is the template, so it ends up inline in the page and illustration.scss can style it
// (and brighten its lines on hover). Each svg carries aria-hidden="true".

@Component({
  selector: 'app-character-illustration',
  templateUrl: './character.svg',
  styleUrl: './illustration.scss',
})
export class CharacterIllustration {}

@Component({
  selector: 'app-campaign-illustration',
  templateUrl: './campaign.svg',
  styleUrl: './illustration.scss',
})
export class CampaignIllustration {}

@Component({
  selector: 'app-join-illustration',
  templateUrl: './join.svg',
  styleUrl: './illustration.scss',
})
export class JoinIllustration {}
